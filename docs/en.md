# Swann

Add the cameras of your Swann recorder (NVR or DVR), or a Swann IP camera, to Gladys: an image of every camera, motion detection, and alerts when a camera stops answering.

The integration talks **directly to your recorder on your home network** (RTSP for the images, ONVIF for the motion). It goes through neither the Swann cloud nor the Swann Security app: nothing leaves your home.

## Before you start

- Give the recorder a **fixed IP address** (DHCP reservation in your router).
- Note the **username and password** of the recorder (the same as in the Swann app or the recorder menu).
- For motion detection, enable **ONVIF** in the recorder network settings, and motion detection on the cameras you want. Note the ONVIF port (often 80 or 8000).

## Install

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Swann** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

Open the **Configuration** tab of the integration:

| Field                   | Purpose                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| Recorder address        | IP or host name of the recorder or camera, e.g. `192.168.1.50`.                                   |
| Username, password      | Those of the recorder.                                                                            |
| Number of cameras       | `0`: detected through ONVIF (1 camera when ONVIF does not answer). Otherwise the channels to add. |
| Motion detection        | Listens to the ONVIF motion events of the recorder.                                               |
| ONVIF port              | Shown in the recorder network settings.                                                           |
| RTSP port and path      | `554` and `/ch{channel2}/1` (sub stream, light) suit most Swann recorders.                        |
| Snapshot URL (optional) | HTTP address of a JPEG image, used instead of RTSP when filled in.                                |
| Image refresh           | Seconds between two images of every camera (60 minimum).                                          |

In the paths, `{channel}` is the channel number (1, 2…), `{channel2}` the same on two digits (01, 02…) and `{host}` the recorder address. For the main stream, use `/ch{channel2}/0`.

Save, then click **Test the connection**: the message tells whether ONVIF answers (model, number of channels) and whether the channel 1 image arrives.

## Usage

Every channel becomes a camera in the **Discovery** tab of the integration (`Swann CH1`, `Swann CH2`…). Add the ones you want and rename them: their identifier does not depend on the name.

Each camera has:

- an **image**, refreshed at the chosen interval, on every motion and on demand (dashboard live view, "show me the camera" in the chat);
- a **motion** sensor (0/1), fed by ONVIF, with history.

## Scenes and dashboards

### Triggers

- **Motion detected**: a camera detected motion (one event per detection). Filter: the camera. Variables: `camera_name` (camera name) and `channel` (channel number).
- **Camera online / offline**: a camera stopped answering, or answers again. Filters: the camera, the new state (`online` / `offline`). Variables: `status`, `camera_name`, `channel`.

Example: "Motion detected on Garden" → Gladys action "Send a camera image" to receive the image taken when it moved.

### Actions

- **Take a snapshot**: captures a fresh image of a camera and publishes it (handy before "Send a camera image"). Output: `captured` (true/false).
- **Refresh all cameras**: captures an image of every camera. Outputs: `online_count` and `offline_count`.

### "Swann cameras" widget

The dashboard widget shows how many cameras are online, the motion in progress, the last image (of the camera picked in its settings, otherwise of the last one that saw motion), the state of every channel, and a **Refresh images** button.

## Troubleshooting

- **No image**: check the address, the RTSP port and the credentials; try the `/ch{channel2}/0` path. Some models serve `/ch{channel}/0` (no leading zero).
- **No motion**: ONVIF must be enabled on the recorder, with the right port, and motion detection set on the camera. "Test the connection" tells whether ONVIF answers.
- **Changing the address** of the recorder keeps the same cameras when ONVIF gives its serial number; without ONVIF, new cameras are created.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-swann/issues).
