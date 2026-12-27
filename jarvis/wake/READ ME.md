# "Hey Jarvis" in the browser

- `melspectrogram.onnx`, `embedding_model.onnx`, `hey_jarvis_v0.1.onnx`: openWakeWord v0.5.1, <https://github.com/dscripka/openWakeWord>. The models are CC BY-NC-SA 4.0: for private use, not for earning money. The same files as in the PC version (`installer/models.json`).
- `ort*.mjs`, `ort*.wasm`: onnxruntime-web 1.31.1, MIT, <https://github.com/microsoft/onnxruntime>.

If one of them changes, give `LARGE_STORE` in `sw.js` another number.
