# ModelFit

ModelFit is a local browser dashboard that reads your Windows laptop's CPU, available RAM, NVIDIA GPU memory and free model-drive space. It estimates which models can fit in GPU memory or system RAM, downloads selected models through Ollama and lets you submit a prompt directly from the dashboard.

1. Install Node.js 20 or newer and Ollama.
2. Start the Ollama desktop app.
3. Double-click Launch.cmd in the extracted folder. The dashboard opens at http://127.0.0.1:8765. You can also run node server.mjs and open the same address.
4. Refresh hardware, select Download on a model, then select Run model after it installs.

Fit estimates use the catalog download size plus approximate runtime memory at a 2,048-token context. Runtime overhead, context length and concurrent applications can change the result. CPU fit estimates capacity, and speed depends on the processor. The GPU check uses NVIDIA's nvidia-smi. Machines without this utility receive CPU estimates. If Ollama runs with a custom model directory, set OLLAMA_MODELS for the dashboard as well.

[Qwen tags](https://ollama.com/library/qwen2.5/tags) · [Llama tags](https://ollama.com/library/llama3.2/tags) · [Pull API](https://docs.ollama.com/api/pull) · [Chat API](https://docs.ollama.com/api/chat)
