# Pacman Hello

A deliberately small example plugin for PacmanNTQQ. It demonstrates:

- main/preload/renderer entrypoints;
- the per-plugin data/config store;
- namespaced renderer IPC;
- DOM/CSS injection and a plugin-created webpage;
- lifecycle and privacy hooks.

Install it from this repository:

```bash
pacntqq install ./examples/plugins/hello
pacntqq enable pacman-hello
pacntqq run
```

The installer snapshots non-git local directories into their own git repository,
so this example is versioned like any other installed plugin. Publishing it as a
standalone `.git` repository is recommended for distribution.
