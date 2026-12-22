/* SPDX-License-Identifier: GPL-3.0-or-later */

#include <windowsx.h>

typedef struct {
    GstPad *pad;
    WNDPROC previous_proc;
    UINT32 contact;
} MirrorWindow;

static const wchar_t mirror_window_property[] = L"LanMirror.WindowInput";

static gboolean is_promoted_touch_mouse_message(UINT message)
{
    /* Win32 tags compatibility mouse events with the tablet signature and touch bit. */
    const ULONG_PTR touch_mask = 0xFFFFFF80;
    const ULONG_PTR touch_signature = 0xFF515780;
    return message >= WM_MOUSEFIRST && message <= WM_MOUSELAST &&
           ((ULONG_PTR) GetMessageExtraInfo() & touch_mask) == touch_signature;
}

static void cancel_mirror_touch(MirrorWindow *input)
{
    if (!input->contact) return;
    input->contact = 0;
    fputs(INPUT_PREFIX "touch-cancel\n", stderr);
    fflush(stderr);
}

static gboolean map_touch_position(HWND window, GstPad *pad, LPARAM location, gboolean clip,
                                   int *x, int *y)
{
    GstCaps *caps = gst_pad_get_current_caps(pad);
    GstVideoInfo info;
    gboolean have_video = caps && gst_video_info_from_caps(&info, caps);
    if (caps) gst_caps_unref(caps);
    if (!have_video) return FALSE;

    RECT client;
    POINT point = { GET_X_LPARAM(location), GET_Y_LPARAM(location) };
    if (!ScreenToClient(window, &point) || !GetClientRect(window, &client)) return FALSE;
    guint display_width, display_height;
    if (!gst_video_calculate_display_ratio(&display_width, &display_height, info.width, info.height,
                                          info.par_n, info.par_d, 1, 1)) return FALSE;
    GstVideoRectangle source = { 0, 0, display_width, display_height };
    GstVideoRectangle target = { 0, 0, client.right, client.bottom };
    GstVideoRectangle picture;
    gst_video_center_rect(&source, &target, &picture, TRUE);
    if (picture.w < 2 || picture.h < 2) return FALSE;

    int local_x = point.x - picture.x;
    int local_y = point.y - picture.y;
    if (!clip && (local_x < 0 || local_y < 0 || local_x >= picture.w || local_y >= picture.h))
        return FALSE;
    *x = (int) ((gint64) CLAMP(local_x, 0, picture.w - 1) * HID_POSITION_MAX / (picture.w - 1));
    *y = (int) ((gint64) CLAMP(local_y, 0, picture.h - 1) * HID_POSITION_MAX / (picture.h - 1));
    return TRUE;
}

static gboolean handle_mirror_touch(HWND window, MirrorWindow *input, UINT message,
                                    WPARAM flags, LPARAM location)
{
    if (message < WM_POINTERUPDATE || message > WM_POINTERCAPTURECHANGED) return FALSE;
    UINT32 contact = GET_POINTERID_WPARAM(flags);
    if (!contact) return FALSE;
    POINTER_INPUT_TYPE type;
    if (contact != input->contact && (!GetPointerType(contact, &type) || type != PT_TOUCH))
        return FALSE;

    /* Consume touchscreen messages here, before Windows turns them into mouse clicks. */
    if (message == WM_POINTERDOWN && input->contact) {
        cancel_mirror_touch(input);
        return TRUE;
    }
    if (message == WM_POINTERDOWN && !IS_POINTER_PRIMARY_WPARAM(flags)) return TRUE;
    if (message != WM_POINTERDOWN && contact != input->contact) return TRUE;
    if (message == WM_POINTERCAPTURECHANGED || IS_POINTER_CANCELED_WPARAM(flags)) {
        cancel_mirror_touch(input);
        return TRUE;
    }
    if (message != WM_POINTERDOWN && message != WM_POINTERUPDATE && message != WM_POINTERUP)
        return TRUE;

    int x, y;
    gboolean continuing = message != WM_POINTERDOWN;
    if (!map_touch_position(window, input->pad, location, continuing, &x, &y)) {
        cancel_mirror_touch(input);
        return TRUE;
    }
    if (message == WM_POINTERDOWN) {
        SetFocus(window);
        input->contact = contact;
    }
    if (message == WM_POINTERUP) input->contact = 0;

    const char *event = message == WM_POINTERDOWN ? "touch-down" :
                        message == WM_POINTERUP ? "touch-up" : "touch-move";
    fprintf(stderr, INPUT_PREFIX "%s %d %d\n", event, x, y);
    fflush(stderr);
    return TRUE;
}
