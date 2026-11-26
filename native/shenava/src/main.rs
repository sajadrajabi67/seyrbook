use std::error::Error;
use tract_onnx::prelude::*;

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1);
    let model_path = args.next().unwrap_or_else(|| "model.int4.onnx".to_string());
    let audio_frames: usize = args.next().unwrap_or_else(|| "25".to_string()).parse()?;

    eprintln!("Loading Shenava INT4 ONNX graph with tract...");
    let model = tract_onnx::onnx()
        .model_for_path(&model_path)?
        .into_optimized()?
        .into_runnable()?;

    let mut cache_channel = Tensor::from_shape(
        &[1, 16, 70, 256],
        &vec![0.0f32; 16 * 70 * 256],
    )?;
    let mut cache_time = Tensor::from_shape(
        &[1, 16, 256, 8],
        &vec![0.0f32; 16 * 256 * 8],
    )?;
    let mut cache_len = Tensor::from_shape(&[1], &[0i64])?;

    for step in 1..=3 {
        let audio = Tensor::from_shape(
            &[1, 80, audio_frames],
            &vec![0.0f32; 80 * audio_frames],
        )?;
        let length = Tensor::from_shape(&[1], &[audio_frames as i64])?;
        let outputs = model.run(tvec![
            audio.into(),
            length.into(),
            cache_channel.clone().into(),
            cache_time.clone().into(),
            cache_len.clone().into(),
        ])?;

        eprintln!("Step {step} output tensors:");
        for (i, value) in outputs.iter().enumerate() {
            let tensor = value.clone().into_tensor();
            eprintln!("  output {i}: dtype={:?}, shape={:?}", tensor.datum_type(), tensor.shape());
        }

        if outputs.len() != 5 {
            return Err(format!("Expected 5 outputs, got {}", outputs.len()).into());
        }
        let logits = outputs[0].to_plain_array_view::<f32>()?;
        let shape = logits.shape();
        if shape.len() != 3 || shape[0] != 1 || *shape.last().unwrap_or(&0) != 1025 {
            return Err(format!("Unexpected CTC output shape: {shape:?}").into());
        }

        // The output order is validated from the runtime facts above before cache wiring.
        cache_channel = outputs[2].clone().into_tensor();
        cache_time = outputs[3].clone().into_tensor();
        let cache_len_dims = outputs[4].to_plain_array_view::<TDim>()?;
        let cache_len_value = cache_len_dims[0]
            .as_i64()
            .ok_or("cache length output is not a concrete integer")?;
        cache_len = Tensor::from_shape(&[1], &[cache_len_value])?;
        eprintln!("tract step {step}: logits={shape:?}; cache hand-off OK");
    }

    println!("PASS: tract loaded and executed {model_path} with {audio_frames} input frames for three chunks.");
    Ok(())
}
