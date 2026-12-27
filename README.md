# ModelFit

ModelFit is a local browser dashboard that reads your Windows laptop's CPU, available RAM, NVIDIA GPU memory and free model-drive space. It estimates which models can fit in GPU memory or system RAM, downloads selected models through Ollama and lets you submit a prompt directly from the dashboard.

1. Install Node.js 20 or newer.
2. Start Ollama for registry downloads, or configure llama.cpp and a local model as described below.
3. Double-click Launch.cmd in the extracted folder. The dashboard opens at http://127.0.0.1:8765. You can also run node server.mjs and open the same address.
4. Refresh hardware and select **Run model** on an available model. Select **Download** first if you want to install it from Ollama's registry.

Fit estimates use the catalog download size plus approximate runtime memory at a 2,048-token context. Runtime overhead, context length and concurrent applications can change the result. CPU fit estimates capacity, and speed depends on the processor. The GPU check uses NVIDIA's nvidia-smi. Machines without this utility receive CPU estimates. If Ollama runs with a custom model directory, set OLLAMA_MODELS for the dashboard as well.

## llama.cpp fallback

Put a chat-tuned GGUF in `Documents\Codex\ModelFit\models` or set `MODELFIT_GGUF_DIR`. Name the file after a catalog ID with the colon replaced by a hyphen, for example `qwen2.5-0.5b.gguf` for `qwen2.5:0.5b`. ModelFit looks for `llama-server` in Docker's local inference directory and on PATH. Set `MODELFIT_LLAMA_SERVER` to use a different executable.

A card marked **llama.cpp ready** can run even while Ollama is offline. For an Ollama-installed model that also has a GGUF, ModelFit tries Ollama first and switches to llama.cpp after an error or a 45-second response timeout. The reply identifies the runtime. Downloads still use Ollama. GGUF files stay on your laptop.

ModelFit starts a loopback-only llama.cpp process for each fallback prompt and closes it when the prompt completes. Use `MODELFIT_LLAMA_DEVICE` to select a device such as `Vulkan0`, or set `MODELFIT_GPU_LAYERS=0` to use the CPU. [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)

[Qwen tags](https://ollama.com/library/qwen2.5/tags) · [Llama tags](https://ollama.com/library/llama3.2/tags) · [Pull API](https://docs.ollama.com/api/pull) · [Chat API](https://docs.ollama.com/api/chat)
