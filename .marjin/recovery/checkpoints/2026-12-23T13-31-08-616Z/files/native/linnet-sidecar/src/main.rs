use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use hound::{SampleFormat, WavSpec, WavWriter};
use linnet_tts::{Linnet, Session, SynthParams, VoiceLatents};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_FILE: AtomicU64 = AtomicU64::new(1);

fn emit(value: Value) {
    println!("{}", value);
    let _ = io::stdout().flush();
}

fn write_wav(samples: &[f32]) -> Result<Vec<u8>, String> {
    let sequence = NEXT_FILE.fetch_add(1, Ordering::Relaxed);
    let path: PathBuf = std::env::temp_dir().join(format!("marjin-linnet-{sequence}.wav"));
    let spec = WavSpec { channels: 1, sample_rate: 24_000, bits_per_sample: 32, sample_format: SampleFormat::Float };
    let result = (|| -> Result<Vec<u8>, String> {
        let mut writer = WavWriter::create(&path, spec).map_err(|e| e.to_string())?;
        for sample in samples { writer.write_sample(*sample).map_err(|e| e.to_string())?; }
        writer.finalize().map_err(|e| e.to_string())?;
        fs::read(&path).map_err(|e| e.to_string())
    })();
    let _ = fs::remove_file(path);
    result
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 4 {
        eprintln!("Usage: marjin-linnet-sidecar <weights.safetensors> <tokenizer.model> <voices-directory>");
        std::process::exit(2);
    }
    let weights = &args[1];
    let tokenizer = &args[2];
    let voices_dir = Path::new(&args[3]);
    let model = match Linnet::load(weights, tokenizer) {
        Ok(model) => model,
        Err(error) => { emit(json!({"type":"fatal","error":error.to_string()})); std::process::exit(1); }
    };
    let mut voices: HashMap<String, VoiceLatents> = HashMap::new();
    emit(json!({"type":"ready","sampleRate":24_000,"runtime":"LinnetTTS Rust"}));

    for line in io::stdin().lock().lines() {
        let line = match line { Ok(line) => line, Err(_) => break };
        let request: Value = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(error) => { emit(json!({"type":"error","error":format!("Invalid request JSON: {error}")})); continue; }
        };
        let id = request.get("id").and_then(Value::as_str).unwrap_or("");
        let action = request.get("type").and_then(Value::as_str).unwrap_or("");
        if action == "shutdown" { emit(json!({"id":id,"ok":true,"type":"shutdown"})); break; }
        if action != "synthesize" {
            emit(json!({"id":id,"ok":false,"error":"Unsupported Linnet sidecar action."}));
            continue;
        }
        let text = request.get("text").and_then(Value::as_str).unwrap_or("").trim();
        let voice_name = request.get("voice").and_then(Value::as_str).unwrap_or("linnet-en-m1");
        if text.is_empty() || text.len() > 12_000 {
            emit(json!({"id":id,"ok":false,"error":"Speech text must contain between 1 and 12,000 characters."}));
            continue;
        }
        if !["linnet-en-m1", "linnet-en-f1"].contains(&voice_name) {
            emit(json!({"id":id,"ok":false,"error":"Unsupported Linnet voice. Choose linnet-en-m1 or linnet-en-f1."}));
            continue;
        }
        if !voices.contains_key(voice_name) {
            let voice_path = voices_dir.join(format!("{voice_name}.npy"));
            match VoiceLatents::load(&voice_path) {
                Ok(voice) => { voices.insert(voice_name.to_string(), voice); }
                Err(error) => { emit(json!({"id":id,"ok":false,"error":format!("Could not load Linnet voice: {error}")})); continue; }
            }
        }
        let voice = voices.get(voice_name).expect("voice inserted above");
        let synthesis = (|| -> Result<Vec<u8>, String> {
            let mut session = Session::new(&model, voice, SynthParams::default()).map_err(|e| e.to_string())?;
            session.prime(text).map_err(|e| e.to_string())?;
            let mut samples = Vec::new();
            while let Some(chunk) = session.step() { samples.extend_from_slice(chunk); }
            if samples.is_empty() { return Err("Linnet produced no audio samples.".to_string()); }
            write_wav(&samples)
        })();
        match synthesis {
            Ok(wav) => emit(json!({"id":id,"ok":true,"mime":"audio/wav","sampleRate":24_000,"audio":BASE64.encode(wav)})),
            Err(error) => emit(json!({"id":id,"ok":false,"error":error})),
        }
    }
}
