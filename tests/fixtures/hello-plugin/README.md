# Pacman Hello

A deliberately small example plugin for PacmanNTQQ. It demonstrates:

- main/preload/renderer entrypoints;
- the per-plugin data/config store;
- namespaced renderer IPC;
- DOM/CSS injection and a plugin-created webpage;
- lifecycle and privacy hooks.

This directory is a test fixture used by PacmanNTQQ's own loader/renderer integration tests. It is not
part of the built-in plugin index; the user-facing bundled plugin is
`examples/plugins/onebotv11`.

The installer snapshots non-git local directories into their own git repository,
so this example is versioned like any other installed plugin. Publishing it as a
standalone `.git` repository is recommended for distribution.
