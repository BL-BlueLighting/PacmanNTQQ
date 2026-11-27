/*
 * PacmanNTQQ privacy guard.
 *
 * A small LD_PRELOAD shim that intercepts libc read-style file APIs and
 * denies/records attempts to read below a configured user home, except for
 * explicitly allowed roots (the PacmanNTQQ data directory and any user
 * configured exceptions).
 *
 * Like every LD_PRELOAD interposer this is best-effort: statically linked
 * binaries and raw syscalls bypass it. The loader combines it with an
 * /proc-based watchdog and fails closed when this guard cannot initialize.
 *
 * Build: cc -shared -fPIC -O2 -pthread -o libqqguard.so guard.c -ldl
 */
#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <unistd.h>

#ifndef PATH_MAX
#define PATH_MAX 4096
#endif

#define MAX_ALLOW 64
#define MAX_EVENTS_PER_PROCESS 512u
#define EVENT_BUFFER 8192

struct guard_config {
    int enabled;
    int block;
    char home[PATH_MAX];
    char event_log[PATH_MAX];
    char allow[MAX_ALLOW][PATH_MAX];
    size_t allow_count;
    int event_fd;
    int ready;
};

static struct guard_config g_cfg;
static pthread_once_t g_once = PTHREAD_ONCE_INIT;
static __thread int g_in_hook;
static unsigned long g_event_count;

typedef int (*real_open_fn)(const char *, int, ...);
typedef int (*real_openat_fn)(int, const char *, int, ...);
typedef FILE *(*real_fopen_fn)(const char *, const char *);
typedef FILE *(*real_freopen_fn)(const char *, const char *, FILE *);
typedef DIR *(*real_opendir_fn)(const char *);

static real_open_fn real_open;
static real_open_fn real_open64;
static real_openat_fn real_openat;
static real_openat_fn real_openat64;
static real_fopen_fn real_fopen;
static real_fopen_fn real_fopen64;
static real_freopen_fn real_freopen;
static real_freopen_fn real_freopen64;
static real_opendir_fn real_opendir;
static int (*real_open_2)(const char *, int);
static int (*real_open64_2)(const char *, int);
static int (*real_openat_2)(int, const char *, int);
static int (*real_openat64_2)(int, const char *, int);

static int raw_open_read(const char *path)
{
    return (int)syscall(SYS_openat, AT_FDCWD, path, O_RDONLY | O_CLOEXEC, 0);
}

static ssize_t raw_read(int fd, void *buffer, size_t size)
{
    return (ssize_t)syscall(SYS_read, fd, buffer, size);
}

static ssize_t raw_write(int fd, const void *buffer, size_t size)
{
    return (ssize_t)syscall(SYS_write, fd, buffer, size);
}

static ssize_t raw_readlink(const char *path, char *buffer, size_t size)
{
    return (ssize_t)syscall(SYS_readlinkat, AT_FDCWD, path, buffer, size);
}

static int starts_with_path(const char *path, const char *prefix)
{
    size_t length = strlen(prefix);
    if (length == 0 || length >= PATH_MAX) return 0;
    if (strncmp(path, prefix, length) != 0) return 0;
    return path[length] == '\0' || path[length] == '/';
}

static void trim_trailing_slash(char *value)
{
    size_t length = strlen(value);
    while (length > 1 && value[length - 1] == '/') {
        value[--length] = '\0';
    }
}

static int join_path(const char *base, const char *relative, char *output, size_t size)
{
    if (strcmp(relative, ".") == 0) {
        if (strlen(base) + 1 > size) return -1;
        strcpy(output, base);
        return 0;
    }
    if (strcmp(relative, "..") == 0) {
        if (strcmp(base, "/") == 0) {
            if (size < 2) return -1;
            strcpy(output, "/");
            return 0;
        }
        size_t length = strlen(base);
        while (length > 1 && base[length - 1] != '/') length--;
        if (length > 1) length--;
        if (length + 1 > size) return -1;
        memcpy(output, base, length);
        output[length] = '\0';
        return 0;
    }
    size_t base_length = strlen(base);
    if (base_length + strlen(relative) + 2 > size) return -1;
    if (strcmp(base, "/") == 0) {
        snprintf(output, size, "/%s", relative);
    } else {
        snprintf(output, size, "%s/%s", base, relative);
    }
    return 0;
}

/*
 * Lexically normalize an absolute path. Symlink resolution is deliberately not
 * performed: doing so would itself require opening user files.
 */
static int normalize_absolute(const char *input, char *output, size_t size)
{
    if (!input || input[0] != '/') return -1;
    size_t out = 0;
    const char *cursor = input;
    if (size < 2) return -1;
    output[out++] = '/';
    while (*cursor) {
        while (*cursor == '/') cursor++;
        if (!*cursor) break;
        const char *start = cursor;
        while (*cursor && *cursor != '/') cursor++;
        size_t length = (size_t)(cursor - start);
        if (length == 1 && start[0] == '.') continue;
        if (length == 2 && start[0] == '.' && start[1] == '.') {
            while (out > 1 && output[out - 1] != '/') out--;
            if (out > 1) out--;
            continue;
        }
        size_t required = length + (out > 1 ? 1 : 0);
        if (out + required + 1 > size) return -1;
        if (out > 1) output[out++] = '/';
        memcpy(output + out, start, length);
        out += length;
    }
    output[out] = '\0';
    return 0;
}

static int resolve_path(int dirfd, const char *input, char *output, size_t size)
{
    char joined[PATH_MAX * 2];
    if (!input || !*input) return -1;
    if (input[0] == '/') {
        return normalize_absolute(input, output, size);
    }

    char base[PATH_MAX];
    base[0] = '\0';
    if (dirfd == AT_FDCWD) {
        ssize_t length = raw_readlink("/proc/self/cwd", base, sizeof(base) - 1);
        if (length <= 0) return -1;
        base[length] = '\0';
    } else {
        char proc[64];
        snprintf(proc, sizeof(proc), "/proc/self/fd/%d", dirfd);
        ssize_t length = raw_readlink(proc, base, sizeof(base) - 1);
        if (length <= 0) return -1;
        base[length] = '\0';
        if (base[0] != '/') {
            /* A proc fd link for a path can carry a " (deleted)" suffix. */
            if (strncmp(base, "pipe:", 5) == 0 || strncmp(base, "socket:", 7) == 0 ||
                strncmp(base, "anon_inode:", 11) == 0) {
                return -1;
            }
            return -1;
        }
    }

    /* Drop the annotative suffix Linux adds to deleted proc fd targets. */
    char *deleted = strstr(base, " (deleted)");
    if (deleted) *deleted = '\0';

    if (join_path(base, input, joined, sizeof(joined)) != 0) return -1;
    return normalize_absolute(joined, output, size);
}

static int load_config_file(const char *library_path)
{
    char config_path[PATH_MAX];
    char directory[PATH_MAX];
    const char *slash = strrchr(library_path, '/');
    if (!slash) {
        snprintf(directory, sizeof(directory), ".");
    } else {
        size_t length = (size_t)(slash - library_path);
        if (length >= sizeof(directory)) return -1;
        memcpy(directory, library_path, length);
        directory[length] = '\0';
    }
    if (snprintf(config_path, sizeof(config_path), "%s/guard.conf", directory) >=
        (int)sizeof(config_path)) {
        return -1;
    }

    int fd = raw_open_read(config_path);
    if (fd < 0) return -1;

    char buffer[32768];
    size_t used = 0;
    for (;;) {
        if (used + 1 >= sizeof(buffer)) break;
        ssize_t count = raw_read(fd, buffer + used, sizeof(buffer) - used - 1);
        if (count < 0) {
            if (errno == EINTR) continue;
            syscall(SYS_close, fd);
            return -1;
        }
        if (count == 0) break;
        used += (size_t)count;
    }
    syscall(SYS_close, fd);
    buffer[used] = '\0';

    char *saveptr = NULL;
    for (char *line = strtok_r(buffer, "\n", &saveptr); line;
         line = strtok_r(NULL, "\n", &saveptr)) {
        while (*line == ' ' || *line == '\t') line++;
        char *end = line + strlen(line);
        while (end > line && (end[-1] == '\r' || end[-1] == ' ' || end[-1] == '\t')) {
            *--end = '\0';
        }
        if (!*line || *line == '#') continue;
        char *equals = strchr(line, '=');
        if (!equals) continue;
        *equals = '\0';
        char *key = line;
        char *value = equals + 1;
        if (strcmp(key, "home") == 0) {
            if (value[0] == '/') {
                snprintf(g_cfg.home, sizeof(g_cfg.home), "%s", value);
                trim_trailing_slash(g_cfg.home);
            }
        } else if (strcmp(key, "event_log") == 0) {
            if (value[0] == '/') {
                snprintf(g_cfg.event_log, sizeof(g_cfg.event_log), "%s", value);
            }
        } else if (strcmp(key, "block") == 0) {
            g_cfg.block = (strcmp(value, "0") != 0);
        } else if (strcmp(key, "allow") == 0) {
            if (value[0] == '/' && g_cfg.allow_count < MAX_ALLOW) {
                char normalized[PATH_MAX];
                if (normalize_absolute(value, normalized, sizeof(normalized)) == 0) {
                    trim_trailing_slash(normalized);
                    snprintf(g_cfg.allow[g_cfg.allow_count], PATH_MAX, "%s", normalized);
                    g_cfg.allow_count++;
                }
            }
        }
    }

    if (g_cfg.home[0] != '/' || g_cfg.event_log[0] != '/') return -1;
    if (strcmp(g_cfg.home, "/") == 0) return -1;
    return 0;
}

static void write_event(const char *kind, const char *call, const char *path, int blocked)
{
    if (!g_cfg.enabled || g_cfg.event_fd < 0) return;
    unsigned long count = __sync_fetch_and_add(&g_event_count, 1);
    if (count >= MAX_EVENTS_PER_PROCESS) return;

    char buffer[EVENT_BUFFER];
    int length = 0;
    if (strcmp(kind, "ready") == 0) {
        length = snprintf(buffer, sizeof(buffer),
                          "{\"t\":\"ready\",\"pid\":%ld,\"version\":1}\n", (long)getpid());
    } else {
        length = snprintf(buffer, sizeof(buffer),
                          "{\"t\":\"%s\",\"pid\":%ld,\"call\":\"%s\",\"path\":\"",
                          kind, (long)getpid(), call ? call : "read");
        if (length < 0 || length >= (int)sizeof(buffer) - 64) return;

        if (path) {
            size_t room = sizeof(buffer) - (size_t)length - 64;
            size_t written = 0;
            for (const unsigned char *cursor = (const unsigned char *)path;
                 *cursor && written < room; cursor++) {
                unsigned char character = *cursor;
                if (character == '"' || character == '\\') {
                    buffer[length++] = '\\';
                    buffer[length++] = (char)character;
                    written += 2;
                } else if (character < 0x20) {
                    int escaped = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                                           "\\u%04x", character);
                    if (escaped <= 0) break;
                    length += escaped;
                    written += (size_t)escaped;
                } else {
                    buffer[length++] = (char)character;
                    written++;
                }
            }
        }
        int tail = snprintf(buffer + length, sizeof(buffer) - (size_t)length,
                            "\",\"blocked\":%s}\n", blocked ? "true" : "false");
        if (tail <= 0) return;
        length += tail;
    }
    if (length <= 0) return;
    const char *data = buffer;
    size_t remaining = (size_t)length;
    while (remaining > 0) {
        ssize_t count = raw_write(g_cfg.event_fd, data, remaining);
        if (count < 0) {
            if (errno == EINTR) continue;
            break;
        }
        data += count;
        remaining -= (size_t)count;
    }
}

static int is_protected_path(const char *path)
{
    if (!g_cfg.enabled) return 0;
    if (!starts_with_path(path, g_cfg.home)) return 0;
    for (size_t i = 0; i < g_cfg.allow_count; i++) {
        if (starts_with_path(path, g_cfg.allow[i])) return 0;
    }
    return 1;
}

static int check_read_path(int dirfd, const char *path, const char *call)
{
    if (!g_cfg.enabled || !path) return 0;
    char resolved[PATH_MAX];
    if (resolve_path(dirfd, path, resolved, sizeof(resolved)) != 0) return 0;
    if (!is_protected_path(resolved)) return 0;
    int blocked = g_cfg.block;
    write_event("read", call, resolved, blocked);
    return blocked;
}

static int file_flags_are_readable(int flags)
{
#ifdef O_PATH
    if (flags & O_PATH) return 0;
#endif
    return (flags & O_ACCMODE) != O_WRONLY;
}

static int fopen_mode_is_readable(const char *mode)
{
    if (!mode || !*mode) return 0;
    if (strchr(mode, '+')) return 1;
    return mode[0] == 'r';
}

static void *next_symbol(const char *name)
{
    return dlsym(RTLD_NEXT, name);
}

static void guard_init_once(void)
{
    g_cfg.block = 1;
    real_open = (real_open_fn)next_symbol("open");
    real_open64 = (real_open_fn)next_symbol("open64");
    real_openat = (real_openat_fn)next_symbol("openat");
    real_openat64 = (real_openat_fn)next_symbol("openat64");
    real_fopen = (real_fopen_fn)next_symbol("fopen");
    real_fopen64 = (real_fopen_fn)next_symbol("fopen64");
    real_freopen = (real_freopen_fn)next_symbol("freopen");
    real_freopen64 = (real_freopen_fn)next_symbol("freopen64");
    real_opendir = (real_opendir_fn)next_symbol("opendir");
    real_open_2 = (int (*)(const char *, int))next_symbol("__open_2");
    real_open64_2 = (int (*)(const char *, int))next_symbol("__open64_2");
    real_openat_2 = (int (*)(int, const char *, int))next_symbol("__openat_2");
    real_openat64_2 = (int (*)(int, const char *, int))next_symbol("__openat64_2");

    Dl_info info;
    if (!dladdr((void *)guard_init_once, &info) || !info.dli_fname) return;
    if (load_config_file(info.dli_fname) != 0) return;

    g_cfg.event_fd = (int)syscall(
        SYS_openat, AT_FDCWD, g_cfg.event_log,
        O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC, 0600);
    if (g_cfg.event_fd < 0) return;
    g_cfg.enabled = 1;
    g_cfg.ready = 1;
    write_event("ready", NULL, NULL, 0);
}

static void ensure_initialized(void)
{
    pthread_once(&g_once, guard_init_once);
}

__attribute__((constructor)) static void guard_constructor(void)
{
    /*
     * dlsym()/dladdr() can occasionally open files. Mark the current thread
     * as re-entrant so those internal opens bypass the policy and cannot
     * deadlock pthread_once.
     */
    g_in_hook = 1;
    ensure_initialized();
    g_in_hook = 0;
}

static int should_block(int dirfd, const char *path, int flags, const char *call)
{
    if (!file_flags_are_readable(flags)) return 0;
    if (g_in_hook) return 0;
    g_in_hook = 1;
    ensure_initialized();
    int blocked = check_read_path(dirfd, path, call);
    g_in_hook = 0;
    return blocked;
}

static int should_block_mode(int dirfd, const char *path, const char *mode, const char *call)
{
    if (!fopen_mode_is_readable(mode)) return 0;
    if (g_in_hook) return 0;
    g_in_hook = 1;
    ensure_initialized();
    int blocked = check_read_path(dirfd, path, call);
    g_in_hook = 0;
    return blocked;
}

static int call_real_open(const char *path, int flags, mode_t mode, int wide)
{
    real_open_fn function = wide ? real_open64 : real_open;
    if (function) return function(path, flags, mode);
    return (int)syscall(SYS_openat, AT_FDCWD, path, flags, mode);
}

static int call_real_openat(int dirfd, const char *path, int flags, mode_t mode, int wide)
{
    real_openat_fn function = wide ? real_openat64 : real_openat;
    if (function) return function(dirfd, path, flags, mode);
    return (int)syscall(SYS_openat, dirfd, path, flags, mode);
}

#define OPEN_MODE_REQUIRED(flags) \
    (((flags) & O_CREAT) || (((flags) & O_TMPFILE) == O_TMPFILE))

#define DEFINE_OPEN(name, type, target)                                           \
    int name(const char *path, int flags, ...)                                    \
    {                                                                             \
        mode_t mode = 0;                                                          \
        if (OPEN_MODE_REQUIRED(flags)) {                                          \
            va_list args;                                                         \
            va_start(args, flags);                                                \
            mode = (mode_t)va_arg(args, int);                                     \
            va_end(args);                                                         \
        }                                                                         \
        if (should_block(AT_FDCWD, path, flags, #name)) {                         \
            errno = EACCES;                                                       \
            return -1;                                                            \
        }                                                                         \
        return call_real_open(path, flags, mode, target);                         \
    }

DEFINE_OPEN(open, int, 0)
DEFINE_OPEN(open64, int, 1)

#define DEFINE_OPENAT(name, type, target)                                         \
    int name(int dirfd, const char *path, int flags, ...)                         \
    {                                                                             \
        mode_t mode = 0;                                                          \
        if (OPEN_MODE_REQUIRED(flags)) {                                          \
            va_list args;                                                         \
            va_start(args, flags);                                                \
            mode = (mode_t)va_arg(args, int);                                     \
            va_end(args);                                                         \
        }                                                                         \
        if (should_block(dirfd, path, flags, #name)) {                            \
            errno = EACCES;                                                       \
            return -1;                                                            \
        }                                                                         \
        return call_real_openat(dirfd, path, flags, mode, target);                \
    }

DEFINE_OPENAT(openat, int, 0)
DEFINE_OPENAT(openat64, int, 1)

int __open_2(const char *path, int flags)
{
    if (should_block(AT_FDCWD, path, flags, "__open_2")) {
        errno = EACCES;
        return -1;
    }
    if (real_open_2) return real_open_2(path, flags);
    return call_real_open(path, flags, 0, 0);
}

int __open64_2(const char *path, int flags)
{
    if (should_block(AT_FDCWD, path, flags, "__open64_2")) {
        errno = EACCES;
        return -1;
    }
    if (real_open64_2) return real_open64_2(path, flags);
    return call_real_open(path, flags, 0, 1);
}

int __openat_2(int dirfd, const char *path, int flags)
{
    if (should_block(dirfd, path, flags, "__openat_2")) {
        errno = EACCES;
        return -1;
    }
    if (real_openat_2) return real_openat_2(dirfd, path, flags);
    return call_real_openat(dirfd, path, flags, 0, 0);
}

int __openat64_2(int dirfd, const char *path, int flags)
{
    if (should_block(dirfd, path, flags, "__openat64_2")) {
        errno = EACCES;
        return -1;
    }
    if (real_openat64_2) return real_openat64_2(dirfd, path, flags);
    return call_real_openat(dirfd, path, flags, 0, 1);
}

FILE *fopen(const char *path, const char *mode)
{
    if (should_block_mode(AT_FDCWD, path, mode, "fopen")) {
        errno = EACCES;
        return NULL;
    }
    if (real_fopen) return real_fopen(path, mode);
    return NULL;
}

FILE *fopen64(const char *path, const char *mode)
{
    if (should_block_mode(AT_FDCWD, path, mode, "fopen64")) {
        errno = EACCES;
        return NULL;
    }
    if (real_fopen64) return real_fopen64(path, mode);
    if (real_fopen) return real_fopen(path, mode);
    return NULL;
}

FILE *freopen(const char *path, const char *mode, FILE *stream)
{
    if (should_block_mode(AT_FDCWD, path, mode, "freopen")) {
        errno = EACCES;
        return NULL;
    }
    if (real_freopen) return real_freopen(path, mode, stream);
    return NULL;
}

FILE *freopen64(const char *path, const char *mode, FILE *stream)
{
    if (should_block_mode(AT_FDCWD, path, mode, "freopen64")) {
        errno = EACCES;
        return NULL;
    }
    if (real_freopen64) return real_freopen64(path, mode, stream);
    if (real_freopen) return real_freopen(path, mode, stream);
    return NULL;
}

DIR *opendir(const char *path)
{
    if (should_block(AT_FDCWD, path, O_RDONLY, "opendir")) {
        errno = EACCES;
        return NULL;
    }
    if (real_opendir) return real_opendir(path);
    return NULL;
}
