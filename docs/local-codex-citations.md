# Personal local ChatGPT / Codex citation checks

The primary Aigen app runs in Docker on the owner's PC. Cloudflare routes both aigen.pctechguy.app and studio.pctechguyonline.com to localhost:3000 on this PC. Codex runs on the Windows host using the owner's saved `codex login` ChatGPT connection. This personal integration does not copy ChatGPT credentials into Docker.

Run `scripts/start-codex-service.ps1` on Windows. The main `start-all.ps1` launcher and existing logon tunnel-services launcher also start it. The CLI must be on PATH; `codex login status` must report ChatGPT authentication. Run `codex login` yourself if sign-in is required.

The service creates `.local/host-bridge/codex.json`, containing a separate random service token, an internal host URL, and the selected model. This ignored runtime file is visible inside Docker through the existing read-only `/app/.host-bridge` mount. Never put the file in `public/`, commit it, or configure Cloudflare ingress for port 11436.

The Docker monitor sends a query index to `http://host.docker.internal:11436/probe`. The host permits only the fixed questions in `src/lib/citationQueries.cjs`, authenticates every request, and runs one short, ephemeral, read-only Codex request at a time. User configuration and project instruction discovery are disabled for these sampled shopper answers, along with shell, browser, app, computer and image tools. API-key environment variables are omitted from child processes. Success requires a completed turn and a nonempty final answer. Each attempt has a timeout; failures stop further Codex attempts in that monitoring batch and do not count as successful negative mentions.

The monitor reports a separate `codex` engine, actual configured model, and `webSearch: false`. Historical `chatgpt` API results stay in history. While the local connection is configured, the monitor uses Codex instead of the API-key `chatgpt` lane, avoiding attempts against the unfunded API account. Remove/rename the local connection file to disable Codex and restore the API lane. The integration is disabled on Vercel.

These are samples of a Codex model's knowledge. They do not reproduce ordinary ChatGPT browsing, personalized recommendations, or real user impressions. Runs consume the applicable ChatGPT/Codex allowance and are subject to the account's model access and usage limits.

Ollama remains a separate text provider. ComfyUI remains the local image generator. ChatGPT Plus image generation cannot be selected as an Ollama backend; the documented ChatGPT plan API integration does not support image generation. Images can be created manually in ChatGPT and uploaded to Aigen, or automated with a separately billed image API integration.

Official references:
- https://learn.chatgpt.com/docs/non-interactive-mode
- https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations

Validation: `node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-codex-citations.mjs`. Live checks should use one question, rather than running every configured provider. A Windows process restart and an Aigen image rebuild are needed after changing their respective source files.

In the Studio dashboard, the AI visibility card shows a **Check Codex** button when the local connection is configured. It tests one buyer question using only Codex and shows any failure directly. **Probe now** still runs the full configured batch.
