// SPDX-License-Identifier: MIT
// A virtual LED class with sysfs write semantics, including short pwrite calls.
#define FUSE_USE_VERSION 31
#include <fuse3/fuse.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define PREFIX "flipper-one:rgb:"
struct led {
    const char *name;
    const char *iface;
    int automatic, brightness, r, g, b;
};
static struct led leds[] = {
    {"eth0", "end0", 1, 0, 120, 255, 0},
    {"eth1", "eth1", 1, 0, 120, 255, 0},
    {"wifi", "wlan0", 1, 0, 0, 255, 255},
    {"link", "", 0, 0, 0, 0, 0},
};
enum attr { DIRECTORY, TRIGGER, BRIGHTNESS, MAX_BRIGHTNESS, RGB, INDEX, DEVICE };
static const char *const files[] = {
    NULL, "trigger", "brightness", "max_brightness", "multi_intensity", "multi_index", "device_name",
};

static struct led *lookup(const char *path, enum attr *attr)
{
    if (strncmp(path, "/" PREFIX, sizeof(PREFIX)) != 0)
        return NULL;
    const char *name = path + sizeof(PREFIX);
    for (size_t i = 0; i < sizeof(leds)/sizeof(*leds); ++i) {
        size_t n = strlen(leds[i].name);
        if (strncmp(name, leds[i].name, n) != 0)
            continue;
        if (!name[n]) {
            *attr = DIRECTORY;
            return &leds[i];
        }
        if (name[n] != '/')
            continue;
        for (size_t j = 1; j < sizeof(files)/sizeof(*files); ++j) {
            if (strcmp(name + n + 1, files[j]) == 0) {
                *attr = j;
                return &leds[i];
            }
        }
    }
    return NULL;
}

static int is_writable(enum attr attr) { return attr == TRIGGER || attr == BRIGHTNESS || attr == RGB; }

static int attributes(const char *path, struct stat *st, struct fuse_file_info *fi)
{
    (void)fi;
    memset(st, 0, sizeof(*st));
    enum attr a;
    if (strcmp(path, "/") == 0) a = DIRECTORY;
    else if (!lookup(path, &a)) return -ENOENT;
    st->st_mode = a == DIRECTORY ? S_IFDIR | 0755 : S_IFREG | (is_writable(a) ? 0644 : 0444);
    st->st_nlink = a == DIRECTORY ? 2 : 1;
    st->st_size = a == DIRECTORY ? 0 : 4096;
    return 0;
}

static int list(const char *path, void *out, fuse_fill_dir_t fill, off_t off,
                struct fuse_file_info *fi, enum fuse_readdir_flags flags)
{
    (void)off; (void)fi; (void)flags;
    enum attr a;
    int root = strcmp(path, "/") == 0;
    if (!root && (!lookup(path, &a) || a != DIRECTORY)) return -ENOENT;
    fill(out, ".", NULL, 0, 0);
    fill(out, "..", NULL, 0, 0);
    if (root) {
        char name[64];
        for (size_t i = 0; i < sizeof(leds)/sizeof(*leds); ++i) {
            snprintf(name, sizeof(name), PREFIX "%s", leds[i].name);
            fill(out, name, NULL, 0, 0);
        }
    } else {
        for (size_t i = 1; i < sizeof(files)/sizeof(*files); ++i)
            fill(out, files[i], NULL, 0, 0);
    }
    return 0;
}

static int carrier(const struct led *led)
{
    char path[80], byte;
    snprintf(path, sizeof(path), "/sys/class/net/%s/carrier", led->iface);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0;
    int on = read(fd, &byte, 1) == 1 && byte == '1';
    close(fd);
    return on;
}

static int open_file(const char *path, struct fuse_file_info *fi)
{
    enum attr a;
    if (!lookup(path, &a)) return -ENOENT;
    if (a == DIRECTORY) return -EISDIR;
    if ((fi->flags & O_ACCMODE) != O_RDONLY && !is_writable(a)) return -EACCES;
    fi->direct_io = 1;
    return 0;
}

static int truncate_file(const char *path, off_t size, struct fuse_file_info *fi)
{
    (void)fi;
    enum attr a;
    if (!lookup(path, &a)) return -ENOENT;
    return is_writable(a) && size == 0 ? 0 : -EINVAL;
}

static int read_file(const char *path, char *out, size_t count, off_t off, struct fuse_file_info *fi)
{
    (void)fi;
    enum attr a;
    struct led *led = lookup(path, &a);
    if (!led) return -ENOENT;
    char data[80];
    switch (a) {
      case TRIGGER: snprintf(data, sizeof(data), "%s\n", led->automatic ? "none [netdev]" : "[none] netdev"); break;
      case BRIGHTNESS: snprintf(data, sizeof(data), "%d\n", led->automatic ? 255 * carrier(led) : led->brightness); break;
      case MAX_BRIGHTNESS: strcpy(data, "255\n"); break;
      case RGB: snprintf(data, sizeof(data), "%d %d %d\n", led->r, led->g, led->b); break;
      case INDEX: strcpy(data, "red green blue\n"); break;
      case DEVICE: snprintf(data, sizeof(data), "%s\n", led->iface); break;
      default: return -EISDIR;
    }
    size_t len = strlen(data);
    if (off < 0 || (size_t)off >= len) return 0;
    size_t n = len - (size_t)off;
    if (n > count) n = count;
    memcpy(out, data + off, n);
    return (int)n;
}

static void publish(void)
{
    fputc('{', stdout);
    int comma = 0;
    for (size_t i = 0; i < sizeof(leds)/sizeof(*leds); ++i) {
        struct led *l = &leds[i];
        if (l->automatic) continue;
        printf("%s\"%s\":[%d,%d,%d,%d]", comma ? "," : "", l->name, l->r, l->g, l->b, l->brightness);
        comma = 1;
    }
    puts("}");
    fflush(stdout);
}

static int channel(int x) { return x >= 0 && x <= 255; }

static int write_file(const char *path, const char *bytes, size_t count, off_t off, struct fuse_file_info *fi)
{
    (void)fi;
    enum attr a;
    struct led *led = lookup(path, &a);
    if (!led) return -ENOENT;
    if (!is_writable(a)) return -EACCES;
    char data[48], trailing;
    if (off != 0 || !count || count >= sizeof(data) || memchr(bytes, 0, count)) return -EINVAL;
    memcpy(data, bytes, count);
    data[count] = 0;
    int before = led->automatic, old_value = led->brightness, r = led->r, g = led->g, b = led->b;
    switch (a) {
      case TRIGGER: {
        char name[16];
        if (sscanf(data, "%15s %c", name, &trailing) != 1) return -EINVAL;
        if (strcmp(name, "none") == 0) led->automatic = 0;
        else if (strcmp(name, "netdev") == 0 && led->iface[0]) {
            led->automatic = 1;
            led->r = led == &leds[2] ? 0 : 120;
            led->g = 255;
            led->b = led == &leds[2] ? 255 : 0;
        } else return -EINVAL;
        break;
      }
      case BRIGHTNESS: {
        int value;
        if (sscanf(data, "%3d %c", &value, &trailing) != 1 || !channel(value)) return -EINVAL;
        led->brightness = value;
        break;
      }
      case RGB: {
        int red, green, blue;
        if (sscanf(data, "%3d %3d %3d %c", &red, &green, &blue, &trailing) != 3 ||
            !channel(red) || !channel(green) || !channel(blue)) return -EINVAL;
        led->r = red; led->g = green; led->b = blue;
        break;
      }
      default: return -EACCES;
    }
    if (before != led->automatic || (!led->automatic &&
        (old_value != led->brightness || r != led->r || g != led->g || b != led->b)))
        publish();
    return (int)count;
}

int main(int argc, char **argv)
{
    const struct fuse_operations ops = {
        .getattr=attributes, .readdir=list, .open=open_file, .truncate=truncate_file,
        .read=read_file, .write=write_file,
    };
    return fuse_main(argc, argv, &ops, NULL);
}
