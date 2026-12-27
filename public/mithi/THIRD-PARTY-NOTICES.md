# Mithi browser runtime notices

- **Mithi v1 Edge model and browser demo:** Apache-2.0. Model: https://huggingface.co/Oomni/mithi-v1-edge. Browser demo source: https://huggingface.co/spaces/Oomni/mithi-v1-edge-demo. See `LICENSE`.
- **eSpeak NG:** GPL-3.0. The distributed browser files are in `vendor/espeak/`; see `vendor/espeak/COPYING`.
- **ONNX Runtime Web:** MIT. The browser runtime modules are in `vendor/ort/`; license: https://github.com/microsoft/onnxruntime/blob/main/LICENSE.
- **Pyodide:** MPL-2.0. Loaded from the official CDN at runtime: https://github.com/pyodide/pyodide/blob/main/LICENSE.

The Hindi model runs in a browser worker. Model files are fetched directly from Hugging Face on first use; narration text is processed on the visitor's device. Review and comply with each component's license when redistributing or deploying the app.
