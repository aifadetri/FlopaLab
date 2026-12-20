// SPDX-License-Identifier: MIT
// FlopaLab's root is an EROFS overlay. Only FlipCTL expects a Btrfs
// subvolume label to choose the correct home screen. Leave /proc intact.
#include <stdarg.h>
extern int openat(int, const char*, int, ...);
extern int strcmp(const char*, const char*);
extern char *getenv(const char*);
extern int setenv(const char*,const char*,int);
extern int unsetenv(const char*);
__attribute__((constructor)) static void restore_environment(void) {
    // Don't pass this adapter to hosted apps or to the terminal.
    const char *prev = getenv("FLOPA_APP_PRELOAD");
    if (prev && *prev) setenv("LD_PRELOAD", prev, 1);
    else unsetenv("LD_PRELOAD");
    unsetenv("FLOPA_APP_PRELOAD");
}
int open64(const char *path, int flags, ...) {
    unsigned mode = 0;
    if (flags & (0100 | 020000000)) { // O_CREAT or __O_TMPFILE on Linux/aarch64
        va_list args;
        va_start(args, flags);
        mode = va_arg(args, unsigned);
        va_end(args);
    }
    if ((flags & 3) == 0 && !strcmp(path, "/proc/self/mountinfo"))
        path = "/run/flopalab-mountinfo";
    return openat(-100, path, flags, mode);
}
extern __typeof(open64) open __attribute__((alias("open64")));
