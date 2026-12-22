/* SPDX-License-Identifier: GPL-3.0-or-later */

#ifdef _WIN32
#include <windows.h>
#include <gst/video/navigation.h>
#include <gst/video/video.h>
#include <gst/video/videooverlay.h>
#include <stdio.h>
#include <wchar.h>

#define INPUT_PREFIX "LAN_MIRROR_INPUT "
#define HID_POSITION_MAX 32767

#include "lan_mirror_touch.h"

static LRESULT CALLBACK mirror_window_input(HWND window, UINT message, WPARAM key,
                                             LPARAM flags)
{
    MirrorWindow *input = (MirrorWindow *) GetPropW(window, mirror_window_property);
    if (!input) return DefWindowProcW(window, message, key, flags);
    WNDPROC previous = input->previous_proc;
    if (handle_mirror_touch(window, input, message, key, flags)) return 0;
    if (is_promoted_touch_mouse_message(message)) return 0;
    if (message == WM_LBUTTONUP || message == WM_RBUTTONUP || message == WM_MBUTTONUP) {
        /* GStreamer skips clicks in the letterbox bars. Release there too. */
        LRESULT result = CallWindowProcW(previous, window, message, key, flags);
        int button = message == WM_LBUTTONUP ? 1 : message == WM_RBUTTONUP ? 2 : 3;
        fprintf(stderr, INPUT_PREFIX "release-button %d\n", button);
        fflush(stderr);
        if (button == 1 && GetCapture() == window) ReleaseCapture();
        return result;
    }
    switch (message) {
        case WM_KEYDOWN:
        case WM_KEYUP:
            if (key < 256 && (message == WM_KEYUP || !(flags & (1L << 30)))) {
                if (key == VK_SHIFT)
                    key = MapVirtualKeyW((flags >> 16) & 255, MAPVK_VSC_TO_VK_EX);
                if (key == VK_CONTROL)
                    key = (flags & (1L << 24)) ? VK_RCONTROL : VK_LCONTROL;
                fprintf(stderr, INPUT_PREFIX "key %u %d\n", (unsigned) key, message == WM_KEYDOWN);
                fflush(stderr);
            }
            break;
        case WM_KILLFOCUS:
        case WM_CANCELMODE:
            cancel_mirror_touch(input);
            fputs(INPUT_PREFIX "release\n", stderr);
            fflush(stderr);
            break;
        case WM_MOUSELEAVE:
            if (GetCapture() == window) break;
            fputs(INPUT_PREFIX "leave\n", stderr);
            fflush(stderr);
            break;
        case WM_CAPTURECHANGED:
            fputs(INPUT_PREFIX "leave\n", stderr);
            fflush(stderr);
            break;
        case WM_NCDESTROY:
            cancel_mirror_touch(input);
            SetWindowLongPtrW(window, GWLP_WNDPROC, (LONG_PTR) previous);
            RemovePropW(window, mirror_window_property);
            gst_object_unref(input->pad);
            g_free(input);
            fputs(INPUT_PREFIX "release\n", stderr);
            fflush(stderr);
            break;
    }
    return CallWindowProcW(previous, window, message, key, flags);
}

/* The sink announces the actual HWND once it has created the renderer window. */
static void mirror_window_ready(GstBus *bus, GstMessage *message, gpointer data)
{
    (void) bus;
    const GstStructure *structure = gst_message_get_structure(message);
    guint64 handle;
    if (!structure || !gst_structure_has_name(structure, "have-window-handle") ||
        !gst_structure_get_uint64(structure, "window-handle", &handle)) return;
    HWND window = (HWND) (guintptr) handle;
    DWORD owner = 0;
    if (!GetWindowThreadProcessId(window, &owner) || owner != GetCurrentProcessId() ||
        GetPropW(window, mirror_window_property)) return;

    WNDPROC previous = (WNDPROC) GetWindowLongPtrW(window, GWLP_WNDPROC);
    if (!previous) return;
    MirrorWindow *input = g_new0(MirrorWindow, 1);
    input->pad = gst_object_ref(data);
    input->previous_proc = previous;
    if (!SetPropW(window, mirror_window_property, input)) {
        gst_object_unref(input->pad);
        g_free(input);
        return;
    }
    if (!SetWindowLongPtrW(window, GWLP_WNDPROC, (LONG_PTR) mirror_window_input)) {
        RemovePropW(window, mirror_window_property);
        gst_object_unref(input->pad);
        g_free(input);
    }
}

static void release_window_pad(gpointer data, GClosure *closure)
{
    (void) closure;
    gst_object_unref(data);
}

static HWND renderer_input_window(void)
{
    POINT cursor;
    wchar_t class_name[32];
    if (!GetCursorPos(&cursor)) return NULL;
    HWND window = WindowFromPoint(cursor);
    if (!window || GetWindowThreadProcessId(window, NULL) != GetCurrentThreadId() ||
        !GetClassNameW(window, class_name, G_N_ELEMENTS(class_name)) ||
        wcscmp(class_name, L"GstD3D12Hwnd")) return NULL;

    if (!GetPropW(window, mirror_window_property)) return NULL;
    TRACKMOUSEEVENT tracking = { sizeof(tracking), TME_LEAVE, window, 0 };
    TrackMouseEvent(&tracking);
    return window;
}

static GstPadProbeReturn consume_navigation(GstEvent *event)
{
    gst_event_unref(event);
    return GST_PAD_PROBE_HANDLED;
}

static GstPadProbeReturn mirror_navigation(GstPad *pad, GstPadProbeInfo *probe, gpointer data)
{
    (void) data;
    GstEvent *event = GST_PAD_PROBE_INFO_EVENT(probe);
    if (GST_EVENT_TYPE(event) != GST_EVENT_NAVIGATION) return GST_PAD_PROBE_OK;

    GstNavigationEventType type = gst_navigation_event_get_type(event);
    if (type == GST_NAVIGATION_EVENT_KEY_PRESS || type == GST_NAVIGATION_EVENT_KEY_RELEASE)
        return consume_navigation(event); /* Use Win32 key codes rather than translated key names. */

    HWND window = renderer_input_window();
    if (!window) return consume_navigation(event);

    GstCaps *caps = gst_pad_get_current_caps(pad);
    GstVideoInfo info;
    gboolean have_video = caps && gst_video_info_from_caps(&info, caps);
    if (caps) gst_caps_unref(caps);
    double x, y;
    if (!have_video || !gst_navigation_event_get_coordinates(event, &x, &y))
        return consume_navigation(event);

    /* The sink already converts the client position to video coordinates. */
    int nx = (int) (CLAMP(x / MAX(info.width - 1, 1), 0.0, 1.0) * HID_POSITION_MAX + 0.5);
    int ny = (int) (CLAMP(y / MAX(info.height - 1, 1), 0.0, 1.0) * HID_POSITION_MAX + 0.5);
    GstNavigationModifierType modifiers = GST_NAVIGATION_MODIFIER_NONE;
    gst_navigation_event_parse_modifier_state(event, &modifiers);
    unsigned buttons = ((modifiers & GST_NAVIGATION_MODIFIER_BUTTON1_MASK) ? 1 : 0) |
                       ((modifiers & GST_NAVIGATION_MODIFIER_BUTTON2_MASK) ? 2 : 0) |
                       ((modifiers & GST_NAVIGATION_MODIFIER_BUTTON3_MASK) ? 4 : 0);

    if (type == GST_NAVIGATION_EVENT_MOUSE_MOVE) {
        fprintf(stderr, INPUT_PREFIX "move %d %d %u\n", nx, ny, buttons);
    } else if (type == GST_NAVIGATION_EVENT_MOUSE_SCROLL) {
        double dx, dy;
        if (gst_navigation_event_parse_mouse_scroll_event(event, NULL, NULL, &dx, &dy) && dy != 0) {
            int wheel = (int) CLAMP(dy / WHEEL_DELTA, -8.0, 8.0);
            if (!wheel) wheel = dy > 0 ? 1 : -1;
            fprintf(stderr, INPUT_PREFIX "wheel %d %d %d\n", nx, ny, wheel);
        }
    } else {
        int button;
        if (!gst_navigation_event_parse_mouse_button_event(event, &button, NULL, NULL) ||
            button < 1 || button > 3) return consume_navigation(event);
        gboolean down = type != GST_NAVIGATION_EVENT_MOUSE_BUTTON_RELEASE;
        if (button == 1 && down) SetCapture(window);
        fprintf(stderr, INPUT_PREFIX "button %d %d %d %d\n", nx, ny, button, down);
    }
    fflush(stderr);
    return consume_navigation(event);
}

static void attach_mirror_navigation(GstElement *pipeline, const char *videosink, const char *codec)
{
    if (g_strcmp0(g_getenv("LAN_MIRROR_NAVIGATION"), "1") || g_strcmp0(videosink, "d3d12videosink"))
        return;
    gchar *name = g_strdup_printf("%s_%s", videosink, codec);
    GstElement *sink = gst_bin_get_by_name(GST_BIN(pipeline), name);
    g_free(name);
    if (!sink) return;
    GstPad *pad = gst_element_get_static_pad(sink, "sink");
    if (pad) {
        gst_pad_add_probe(pad, GST_PAD_PROBE_TYPE_EVENT_UPSTREAM, mirror_navigation, NULL, NULL);
        GstBus *bus = gst_element_get_bus(pipeline);
        gst_bus_enable_sync_message_emission(bus);
        g_signal_connect_data(bus, "sync-message::element", G_CALLBACK(mirror_window_ready),
                              gst_object_ref(pad), release_window_pad, 0);
        gst_object_unref(bus);
        gst_object_unref(pad);
    }
    gst_object_unref(sink);
}
#endif
