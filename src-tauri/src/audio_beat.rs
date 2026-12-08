//! 系统音频电平采样 + 起拍（beat）检测。
//!
//! Windows 下用 Core Audio 的 `IAudioMeterInformation`：不需要回环采集、不需要麦克风权限，
//! 直接读默认播放设备的实时峰值电平，开销极小（COM 对象建一次，之后只 poll）。
//! 每 ~33ms 向 WebView 推一帧 `kuro-audio-beat`，前端据此点头摇尾踩点。
//! 其它平台目前保持静默（接口存在，不产生事件）。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
struct AudioBeatPayload {
    level: f32,
    beat: bool,
}

pub struct AudioBeatState {
    pub enabled: Arc<AtomicBool>,
    started: Arc<AtomicBool>,
}

impl Default for AudioBeatState {
    fn default() -> Self {
        Self {
            enabled: Arc::new(AtomicBool::new(false)),
            started: Arc::new(AtomicBool::new(false)),
        }
    }
}

/// 打开 / 关闭音频律动。第一次开启时启一个常驻采样线程，之后只切开关。
pub fn set_enabled(app: &AppHandle, state: &AudioBeatState, enabled: bool) {
    state.enabled.store(enabled, Ordering::Relaxed);
    if !enabled {
        let _ = app.emit(
            "kuro-audio-beat",
            AudioBeatPayload {
                level: 0.0,
                beat: false,
            },
        );
        return;
    }
    if state.started.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    let enabled = state.enabled.clone();
    std::thread::Builder::new()
        .name("kurocat-audio-beat".into())
        .spawn(move || run(app, enabled))
        .ok();
}

#[cfg(not(windows))]
fn run(_app: AppHandle, _enabled: Arc<AtomicBool>) {}

#[cfg(windows)]
fn run(app: AppHandle, enabled: Arc<AtomicBool>) {
    use std::time::{Duration, Instant};

    let mut baseline: f32 = 0.01;
    let mut smoothed: f32 = 0.0;
    let mut prev_smoothed: f32 = 0.0;
    let mut last_beat = Instant::now() - Duration::from_secs(1);
    let mut meter = MeterReader::open();

    loop {
        if !enabled.load(Ordering::Relaxed) {
            meter = None;
            baseline = 0.01;
            smoothed = 0.0;
            prev_smoothed = 0.0;
            std::thread::sleep(Duration::from_millis(220));
            continue;
        }
        if meter.is_none() {
            meter = MeterReader::open();
            if meter.is_none() {
                // 设备可能刚切换（比如插拔耳机），稍后重试
                std::thread::sleep(Duration::from_millis(600));
                continue;
            }
        }

        let peak = meter.as_mut().map(|m| m.peak()).unwrap_or(0.0);
        // 缓慢跟随的平均能量，用来判断"比底噪明显高出一截"
        baseline += (peak - baseline) * 0.03;
        // 两级平滑，滤掉 33ms 采样带来的抖动
        smoothed = smoothed * 0.55 + peak * 0.45;
        let rise = smoothed - prev_smoothed;
        prev_smoothed = smoothed;

        let beat = rise > 0.07
            && smoothed > baseline * 1.5 + 0.03
            && smoothed > 0.04
            && last_beat.elapsed() >= Duration::from_millis(180);
        if beat {
            last_beat = Instant::now();
        }

        let _ = app.emit(
            "kuro-audio-beat",
            AudioBeatPayload {
                level: smoothed.min(1.0),
                beat,
            },
        );
        std::thread::sleep(Duration::from_millis(33));
    }
}

#[cfg(windows)]
struct MeterReader {
    meter: windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation,
}

#[cfg(windows)]
impl MeterReader {
    fn open() -> Option<Self> {
        unsafe {
            use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
            use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
            use windows::Win32::System::Com::{
                CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
            };

            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
            let meter: IAudioMeterInformation = device.Activate(CLSCTX_ALL, None).ok()?;
            Some(Self { meter })
        }
    }

    fn peak(&mut self) -> f32 {
        unsafe { self.meter.GetPeakValue().unwrap_or(0.0) }
    }
}
