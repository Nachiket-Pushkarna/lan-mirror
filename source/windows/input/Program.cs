using System.Text.Json;
using BleHid.Core;

await using var peripheral = new BleHidPeripheral(requireEncryption: true);
peripheral.SelectLocal();
try
{
    await peripheral.StartAsync();
    var input = new PointerInput(peripheral.SendMouseAsync);
    string? selectedDevice = null;
    string? lastStatus = null;
    var read = Task.Run(Console.ReadLine);
    var heartbeat = Task.Delay(250);

    while (true)
    {
        await Task.WhenAny(read, heartbeat);
        var hosts = peripheral.Hosts();
        var device = hosts.Count == 1 && peripheral.SubscribedKeyboardClients == 1 &&
            peripheral.SubscribedMouseClients == 1 ? hosts[0] : null;
        if (selectedDevice != null && (device?.DeviceId != selectedDevice || peripheral.IsLocalTarget))
        {
            await ReleaseInput(peripheral, input);
            input.ClearPosition();
            peripheral.SelectLocal();
            selectedDevice = null;
        }
        var status = selectedDevice != null ? "active"
            : hosts.Count > 1 ? "multiple"
            : device != null ? "paired"
            : "waiting";
        if (lastStatus != status)
        {
            WriteStatus(status);
            lastStatus = status;
        }

        if (heartbeat.IsCompleted) heartbeat = Task.Delay(250);
        if (!read.IsCompleted) continue;
        var line = await read;
        if (line == null || line == "stop") break;
        read = Task.Run(Console.ReadLine);

        if (line == "select" && device != null && peripheral.SelectHost(0))
        {
            if (peripheral.SelectedHostId == device.DeviceId) selectedDevice = device.DeviceId;
            else peripheral.SelectLocal();
            continue;
        }
        if (selectedDevice == null || peripheral.SelectedHostId != selectedDevice) continue;
        await ForwardInput(peripheral, input, line);
    }

    if (selectedDevice != null) await ReleaseInput(peripheral, input);
    peripheral.SelectLocal();
    return 0;
}
catch
{
    WriteStatus("error");
    return 1;
}

static async Task ForwardInput(BleHidPeripheral peripheral, PointerInput pointer, string line)
{
    if (line == "release")
    {
        await ReleaseInput(peripheral, pointer);
        return;
    }
    if (line.Length > 180) return;
    using var input = JsonDocument.Parse(line);
    var report = input.RootElement;
    switch (report.GetProperty("kind").GetString())
    {
        case "pointer":
            int buttons = report.GetProperty("buttons").GetInt32();
            int dx = report.GetProperty("dx").GetInt32();
            int dy = report.GetProperty("dy").GetInt32();
            int wheel = report.GetProperty("wheel").GetInt32();
            if (buttons is >= 0 and <= 7 && dx is >= -127 and <= 127 &&
                dy is >= -127 and <= 127 && wheel is >= -8 and <= 8)
            {
                await pointer.MoveRelativeAsync(buttons, dx, dy, wheel);
            }
            break;
        case "absolute":
            await pointer.MoveAbsoluteAsync(
                report.GetProperty("buttons").GetInt32(), report.GetProperty("x").GetInt32(),
                report.GetProperty("y").GetInt32(), report.GetProperty("wheel").GetInt32(),
                report.TryGetProperty("touch", out var touch) && touch.ValueKind == JsonValueKind.True);
            if (report.TryGetProperty("motion", out var motion) && motion.ValueKind == JsonValueKind.True)
                Console.WriteLine("{\"motionComplete\":true}");
            break;
        case "swipe-page":
            await pointer.SwipePageAsync(report.GetProperty("direction").GetInt32());
            Console.WriteLine("{\"swipeComplete\":true}");
            break;
        case "keyboard":
            byte modifiers = report.GetProperty("modifiers").GetByte();
            var keys = report.GetProperty("keys").EnumerateArray().Select(key => key.GetByte()).ToArray();
            if (keys.Length <= 6 && keys.All(key => key is >= 4 and <= 101))
            {
                await peripheral.SendKeyboardAsync((KeyModifiers)modifiers, keys);
            }
            break;
    }
}

static async Task ReleaseInput(BleHidPeripheral peripheral, PointerInput pointer)
{
    await pointer.ReleaseAsync();
    await peripheral.ReleaseKeysAsync();
}

static void WriteStatus(string status) => Console.WriteLine(JsonSerializer.Serialize(new { status }));
