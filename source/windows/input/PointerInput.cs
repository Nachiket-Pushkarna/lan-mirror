using BleHid.Core;

internal sealed class PointerInput(Func<MouseButtons, int, int, int, Task> sendMouse)
{
    private const int PositionMax = 32767;
    private const int TrackpadScale = 64;
    private const int DragStep = 1200;
    private const int MaximumDragSteps = 10;
    private const int PressLeadMs = 18;
    private const int TouchPositionLeadMs = 32;
    private int x = PositionMax / 2;
    private int y = PositionMax / 2;
    private int buttons;
    private bool hasPosition;
    private long pressedAt;

    public Task MoveRelativeAsync(int nextButtons, int dx, int dy, int wheel) =>
        MoveAbsoluteAsync(nextButtons, Math.Clamp(x + dx * TrackpadScale, 0, PositionMax),
            Math.Clamp(y + dy * TrackpadScale, 0, PositionMax), wheel);

    public async Task MoveAbsoluteAsync(int nextButtons, int nextX, int nextY, int wheel, bool touch = false)
    {
        if (nextButtons is < 0 or > 7 || nextX is < 0 or > PositionMax ||
            nextY is < 0 or > PositionMax || wheel is < -8 or > 8) return;

        bool wasDragging = (buttons & (int)MouseButtons.Left) != 0;
        bool pressesLeft = !wasDragging && (nextButtons & (int)MouseButtons.Left) != 0;
        if (wasDragging && (x != nextX || y != nextY))
            await MoveHeldAsync(nextX, nextY);

        // Separate positioning from hit-testing when a press arrives at a new position.
        if (buttons == 0 && nextButtons != 0 && (!hasPosition || nextX != x || nextY != y))
        {
            await SendAsync(0, nextX, nextY, 0);
            if (touch) await Task.Delay(TouchPositionLeadMs);
        }
        if (!hasPosition || x != nextX || y != nextY || buttons != nextButtons || wheel != 0)
            await SendAsync(nextButtons, nextX, nextY, wheel);
        if (pressesLeft) pressedAt = Environment.TickCount64;
    }

    private async Task MoveHeldAsync(int nextX, int nextY)
    {
        // iOS gets position, button down, held motion, and button up even if Windows
        // delivered the last movement only with the release event.
        long leadRemaining = PressLeadMs - (Environment.TickCount64 - pressedAt);
        if (leadRemaining > 0) await Task.Delay((int)leadRemaining);
        int startX = x;
        int startY = y;
        int dx = nextX - startX;
        int dy = nextY - startY;
        int distance = Math.Max(Math.Abs(dx), Math.Abs(dy));
        int steps = Math.Clamp((distance + DragStep - 1) / DragStep, 1, MaximumDragSteps);
        for (int step = 1; step <= steps; step++)
        {
            await SendAsync(buttons, startX + dx * step / steps, startY + dy * step / steps, 0);
        }
    }

    private async Task SendAsync(int nextButtons, int nextX, int nextY, int wheel)
    {
        await sendMouse((MouseButtons)nextButtons, nextX, nextY, wheel);
        (x, y, buttons, hasPosition) = (nextX, nextY, nextButtons, true);
    }

    public async Task SwipePageAsync(int direction)
    {
        if (buttons != 0 || direction is not (-1 or 1)) return;
        const int middleY = PositionMax / 2;
        const int startOffset = PositionMax / 4;
        int startX = PositionMax / 2 + direction * startOffset;
        int endX = PositionMax / 2 - direction * startOffset;
        await MoveAbsoluteAsync(0, startX, middleY, 0);
        await Task.Delay(35);
        await MoveAbsoluteAsync((int)MouseButtons.Left, startX, middleY, 0);
        for (int part = 1; part <= 8; part++)
        {
            await Task.Delay(16);
            await MoveAbsoluteAsync((int)MouseButtons.Left, startX + (endX - startX) * part / 8, middleY, 0);
        }
        await ReleaseAsync();
    }

    public Task ReleaseAsync() => hasPosition && buttons != 0 ? SendAsync(0, x, y, 0) : Task.CompletedTask;

    public void ClearPosition()
    {
        (x, y, buttons, hasPosition) = (PositionMax / 2, PositionMax / 2, 0, false);
    }
}
