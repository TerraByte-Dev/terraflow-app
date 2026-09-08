//! Diagnostic: list every input device cpal can see, flag the default, and
//! measure a couple of seconds of RMS from each so a silent device is obvious.
//!
//!   cargo run -p terraflow-audio --example devices
//!
//! Written because "Microphone was silent" is indistinguishable, from inside the
//! app, from "the default input device is a virtual cable nobody is feeding".

use std::sync::{Arc, Mutex};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

fn rms_for(device: &cpal::Device, secs: f32) -> anyhow::Result<f32> {
    let cfg = device.default_input_config()?;
    let peak = Arc::new(Mutex::new(0.0f32));
    let sum = Arc::new(Mutex::new((0.0f64, 0usize)));
    let (p, s) = (peak.clone(), sum.clone());

    let stream = device.build_input_stream(
        &cfg.config(),
        move |data: &[f32], _: &cpal::InputCallbackInfo| {
            let mut pk = p.lock().unwrap();
            let mut ac = s.lock().unwrap();
            for &v in data {
                let a = v.abs();
                if a > *pk {
                    *pk = a;
                }
                ac.0 += (v * v) as f64;
                ac.1 += 1;
            }
        },
        |e| eprintln!("    stream error: {e}"),
        None,
    )?;
    stream.play()?;
    std::thread::sleep(Duration::from_secs_f32(secs));
    drop(stream);

    let pk = *peak.lock().unwrap();
    let (acc, n) = *sum.lock().unwrap();
    let rms = if n > 0 { (acc / n as f64).sqrt() as f32 } else { 0.0 };
    println!("    rms {rms:.5}   peak {pk:.5}   frames {n}");
    Ok(rms)
}

fn main() -> anyhow::Result<()> {
    let host = cpal::default_host();
    let default_name = host
        .default_input_device()
        .and_then(|d| d.name().ok())
        .unwrap_or_else(|| "<none>".into());

    println!("cpal host: {:?}", host.id());
    println!("DEFAULT INPUT: {default_name}\n");

    for device in host.input_devices()? {
        let name = device.name().unwrap_or_else(|_| "<unnamed>".into());
        let marker = if name == default_name { "  <-- DEFAULT" } else { "" };
        let cfg = device.default_input_config();
        match cfg {
            Ok(c) => println!(
                "{name}{marker}\n    {} ch @ {} Hz, {:?}",
                c.channels(),
                c.sample_rate().0,
                c.sample_format()
            ),
            Err(e) => {
                println!("{name}{marker}\n    no default config: {e}");
                continue;
            }
        }
        if let Err(e) = rms_for(&device, 2.0) {
            println!("    capture failed: {e}");
        }
    }
    Ok(())
}
