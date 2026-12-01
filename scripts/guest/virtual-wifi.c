// SPDX-License-Identifier: MIT
// Read-only nl80211 scan results for the stock Wi-Fi Scanner in FlopaLab.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <linux/genetlink.h>
#include <linux/nl80211.h>
#include <net/if.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

#define POINTS "/run/flipper-lab/access-points"
#define USB_PATH "/sys/bus/usb/devices/2-1.1"
#define WLAN_DEVICE "/sys/class/net/wlan0/device"
#define SCAN_FAMILY 0x7f01

// The scanner sends and receives each request on the same thread.
static _Thread_local struct {
    unsigned char data[8192];
    size_t len;
    int fd;
} pending;

static int scanner(void)
{
    static _Thread_local int enabled = -1;
    if (enabled >= 0)
        return enabled;
    char exe[4096];
    ssize_t len = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
    if (len < 0)
        return enabled = 0;
    exe[len] = '\0';
    const char *name = strrchr(exe, '/');
    return enabled = getenv("FLIPCTL_HOSTED") && name &&
        strcmp(name + 1, "wifi-scanner-app") == 0;
}

char *realpath(const char *path, char *out)
{
    char *(*original)(const char *, char *) = dlsym(RTLD_NEXT, "realpath");
    if (scanner() && access(POINTS, R_OK) == 0 &&
        (!strcmp(path, USB_PATH) || !strcmp(path, WLAN_DEVICE)))
        return out ? strcpy(out, USB_PATH) : strdup(USB_PATH);
    return original(path, out);
}

static size_t attr(unsigned char *dst, uint16_t type, const void *value, size_t size)
{
    struct nlattr a = {.nla_type = type, .nla_len = NLA_HDRLEN + size};
    size_t padded = NLA_ALIGN(a.nla_len);
    memset(dst, 0, padded);
    memcpy(dst, &a, sizeof(a));
    memcpy(dst + NLA_HDRLEN, value, size);
    return padded;
}

static void reply(const struct nlmsghdr *request, uint16_t type, uint16_t flags,
                  const void *body, size_t size)
{
    struct nlmsghdr h = {
        .nlmsg_len = NLMSG_LENGTH(size), .nlmsg_type = type,
        .nlmsg_flags = flags, .nlmsg_seq = request->nlmsg_seq
    };
    size_t bytes = NLMSG_ALIGN(h.nlmsg_len);
    if (pending.len + bytes > sizeof(pending.data))
        return;
    unsigned char *dst = pending.data + pending.len;
    memset(dst, 0, bytes);
    memcpy(dst, &h, sizeof(h));
    memcpy(dst + NLMSG_HDRLEN, body, size);
    pending.len += bytes;
}

static void ack(const struct nlmsghdr *request, int error)
{
    struct nlmsgerr body = {.error = -error, .msg = *request};
    reply(request, NLMSG_ERROR, 0, &body, sizeof(body));
}

static void access_point(const struct nlmsghdr *request, int index, const char *ssid,
                         int signal, int protected, int joined)
{
    unsigned char bss[192], body[224] = {NL80211_CMD_NEW_SCAN_RESULTS};
    unsigned char ies[64] = {0, 0};
    static const unsigned char rsn[] = {
        48, 20, 1, 0, 0, 15, 172, 4, 1, 0, 0, 15, 172, 4, 1, 0, 0, 15, 172, 2, 0, 0
    };
    size_t name_len = strnlen(ssid, 32);
    ies[1] = name_len;
    memcpy(ies + 2, ssid, name_len);
    size_t ie_len = 2 + name_len;
    if (protected) {
        memcpy(ies + ie_len, rsn, sizeof(rsn));
        ie_len += sizeof(rsn);
    }
    const unsigned char mac[] = {2, 70, 49, 0, 0, index};
    uint32_t freq = 2412 + ((index - 1) % 11) * 5;
    int32_t mbm = signal * 100;
    uint16_t capability = protected ? 0x11 : 1, interval = 100;
    uint32_t association = NL80211_BSS_STATUS_ASSOCIATED;
    size_t n = 0;
    n += attr(bss + n, NL80211_BSS_BSSID, mac, sizeof(mac));
    n += attr(bss + n, NL80211_BSS_FREQUENCY, &freq, sizeof(freq));
    n += attr(bss + n, NL80211_BSS_SIGNAL_MBM, &mbm, sizeof(mbm));
    n += attr(bss + n, NL80211_BSS_BEACON_INTERVAL, &interval, sizeof(interval));
    n += attr(bss + n, NL80211_BSS_CAPABILITY, &capability, sizeof(capability));
    n += attr(bss + n, NL80211_BSS_INFORMATION_ELEMENTS, ies, ie_len);
    if (joined)
        n += attr(bss + n, NL80211_BSS_STATUS, &association, sizeof(association));
    size_t total = GENL_HDRLEN + attr(body + GENL_HDRLEN, NL80211_ATTR_BSS | NLA_F_NESTED, bss, n);
    reply(request, SCAN_FAMILY, NLM_F_MULTI, body, total);
}

static void scan(const struct nlmsghdr *request)
{
    char wifi[16];
    int radio = 0;
    FILE *state = fopen("/run/flipper-lab/state", "r");
    if (state) {
        if (fscanf(state, "%*s %15s %*s %*s %*s %d", wifi, &radio) != 2)
            radio = 0;
        fclose(state);
    }
    if (radio) {
        access_point(request, 1, "Flipper Lab", -57, 0, !strcmp(wifi, "lab"));
        access_point(request, 2, "Flipper Guest", -66, 0, !strcmp(wifi, "guest"));
        FILE *points = fopen(POINTS, "r");
        if (points) {
            char line[128];
            while (fgets(line, sizeof(line), points)) {
                char port[8], security[16], ssid[33], id[16];
                int number;
                if (sscanf(line, "%15s %7s %15s %32[^\n]", id, port, security, ssid) == 4 &&
                    sscanf(id, "net%d", &number) == 1 && number >= 1 && number <= 24 &&
                    !strcmp(port, "wifi"))
                    access_point(request, number + 2, ssid, -60 - number / 2,
                                 !strcmp(security, "password"), !strcmp(wifi, id));
            }
            fclose(points);
        }
    }
    int done = 0;
    reply(request, NLMSG_DONE, NLM_F_MULTI, &done, sizeof(done));
}

static int is_generic(int fd)
{
    int domain, protocol;
    socklen_t len = sizeof(int);
    return getsockopt(fd, SOL_SOCKET, SO_DOMAIN, &domain, &len) == 0 &&
        domain == AF_NETLINK &&
        getsockopt(fd, SOL_SOCKET, SO_PROTOCOL, &protocol, &len) == 0 &&
        protocol == NETLINK_GENERIC;
}

static int wants_nl80211(const unsigned char *msg, size_t len)
{
    for (size_t off = GENL_HDRLEN; off + NLA_HDRLEN <= len;) {
        struct nlattr a;
        memcpy(&a, msg + off, sizeof(a));
        if (a.nla_len < NLA_HDRLEN || a.nla_len > len - off)
            return 0;
        if (a.nla_type == CTRL_ATTR_FAMILY_NAME && a.nla_len == NLA_HDRLEN + sizeof("nl80211"))
            return !memcmp(msg + off + NLA_HDRLEN, "nl80211", sizeof("nl80211"));
        off += NLA_ALIGN(a.nla_len);
    }
    return 0;
}

ssize_t send(int fd, const void *data, size_t len, int flags)
{
    ssize_t (*original)(int, const void *, size_t, int) = dlsym(RTLD_NEXT, "send");
    if (len < NLMSG_HDRLEN + GENL_HDRLEN || !scanner() || !is_generic(fd))
        return original(fd, data, len, flags);
    const unsigned char *bytes = data;
    const unsigned char *genl = bytes + NLMSG_HDRLEN;
    struct nlmsghdr h;
    memcpy(&h, bytes, sizeof(h));
    if (h.nlmsg_len > len || h.nlmsg_len < NLMSG_HDRLEN + GENL_HDRLEN)
        return original(fd, data, len, flags);
    pending.len = 0;
    pending.fd = fd;
    if (h.nlmsg_type == GENL_ID_CTRL && genl[0] == CTRL_CMD_GETFAMILY &&
        wants_nl80211(genl, h.nlmsg_len - NLMSG_HDRLEN) && access(POINTS, R_OK) == 0) {
        unsigned char body[16] = {CTRL_CMD_NEWFAMILY};
        uint16_t family = SCAN_FAMILY;
        size_t used = GENL_HDRLEN + attr(body + GENL_HDRLEN, CTRL_ATTR_FAMILY_ID, &family, sizeof(family));
        reply(&h, GENL_ID_CTRL, 0, body, used);
        ack(&h, 0);
    } else if (h.nlmsg_type == SCAN_FAMILY && genl[0] == NL80211_CMD_GET_SCAN) {
        scan(&h);
    } else if (h.nlmsg_type == SCAN_FAMILY) {
        ack(&h, EOPNOTSUPP);
    } else {
        return original(fd, data, len, flags);
    }
    return len;
}

ssize_t recv(int fd, void *data, size_t len, int flags)
{
    ssize_t (*original)(int, void *, size_t, int) = dlsym(RTLD_NEXT, "recv");
    if (!pending.len || pending.fd != fd)
        return original(fd, data, len, flags);
    size_t size = len < pending.len ? len : pending.len;
    memcpy(data, pending.data, size);
    if (!(flags & MSG_PEEK))
        pending.len = 0;
    return size;
}
