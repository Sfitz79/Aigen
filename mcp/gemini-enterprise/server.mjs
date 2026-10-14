#!/usr/bin/env node
// Gemini Enterprise (Agentspace / Discovery Engine) assistant as an MCP tool.
//
// Calls the Discovery Engine StreamAssist API against your Gemini Enterprise app
// and returns the grounded answer. Authentication is Google ADC / gcloud OAuth
// (the API does not accept a plain Gemini API key for a private enterprise app).
//
// Env:
//   GCP_PROJECT        project id or number            (default 1088548830468)
//   GCP_LOCATION       global | us | eu                (default global)
//   GE_COLLECTION      collection id                   (default default_collection)
//   GE_ENGINE          app / engine id                 (default agentspace-engine)
//   GE_ASSISTANT       assistant id                    (default default_assistant)
//   GOOGLE_ACCESS_TOKEN  optional pre-fetched bearer token (skips gcloud)
//   GE_DEBUG=1         log the raw streamed response to stderr

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const PROJECT = process.env.GCP_PROJECT || "1088548830468";
const LOCATION = process.env.GCP_LOCATION || "global";
const COLLECTION = process.env.GE_COLLECTION || "default_collection";
const ENGINE = process.env.GE_ENGINE || "agentspace-engine";
const ASSISTANT = process.env.GE_ASSISTANT || "default_assistant";
const DEBUG = process.env.GE_DEBUG === "1";

const log = (...args) => {
  if (DEBUG) console.error("[gemini-enterprise]", ...args);
};

function host() {
  return LOCATION === "global"
    ? "https://discoveryengine.googleapis.com"
    : `https://${LOCATION}-discoveryengine.googleapis.com`;
}

function streamAssistUrl() {
  return (
    `${host()}/v1/projects/${PROJECT}/locations/${LOCATION}` +
    `/collections/${COLLECTION}/engines/${ENGINE}/assistants/${ASSISTANT}:streamAssist`
  );
}

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

// gcloud may not be on PATH (the Windows installer nests bin one level deeper).
const GCLOUD_CANDIDATES = [
  "gcloud", // PATH
  "C:\\Program Files (x86)\\Google\\Cloud SDK\\google-cloud-sdk\\bin\\gcloud.cmd",
  "C:\\Program Files (x86)\\Google\\Cloud SDK\\bin\\gcloud.cmd",
  "C:\\Program Files\\Google\\Cloud SDK\\google-cloud-sdk\\bin\\gcloud.cmd",
  "C:\\Program Files\\Google\\Cloud SDK\\bin\\gcloud.cmd",
  `${process.env.LOCALAPPDATA}\\Google\\Cloud SDK\\bin\\gcloud.cmd`,
  "C:\\Python27\\Scripts\\gcloud.cmd",
].filter((p) => p === "gcloud" || existsSync(p));

function resolveGcloud() {
  // Prefer an explicit, existing full path; else rely on PATH via bare "gcloud".
  const full = GCLOUD_CANDIDATES.find((p) => p !== "gcloud");
  if (full) return full;
  if (GCLOUD_CANDIDATES.includes("gcloud")) return "gcloud";
  throw new Error(
    "gcloud not found. Install the Google Cloud SDK or set GOOGLE_ACCESS_TOKEN.",
  );
}

function accessToken() {
  const preset = process.env.GOOGLE_ACCESS_TOKEN;
  if (preset && preset.trim()) return preset.trim();
  try {
    const gcloud = resolveGcloud();
    const out = execFileSync(gcloud, ["auth", "print-access-token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      shell: true,
    });
    const token = out.trim();
    if (!token || token === "(unset)" || /ERROR/i.test(token)) {
      throw new Error(token || "empty token");
    }
    return token;
  } catch (err) {
    throw new Error(
      "No Google access token. Run `gcloud auth login` for an account with the " +
        "discoveryengine.assistants.assist permission, or set GOOGLE_ACCESS_TOKEN. " +
        `Underlying error: ${err.message}`,
    );
  }
}

// The StreamAssist response is a streamed JSON array. Pull out each top-level
// object without assuming the array is well-formed or complete.
function topLevelObjects(body) {
  const objects = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        objects.push(body.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return objects;
}

function collectFragments(answer) {
  const parts = [];
  if (!answer || !Array.isArray(answer.replies)) return parts;
  for (const reply of answer.replies) {
    const content = reply?.groundedContent?.content;
    if (content && typeof content.text === "string" && content.thought !== true) {
      parts.push(content.text);
    }
  }
  return parts;
}

async function streamAssist(query, session) {
  const payload = { query: { text: query } };
  if (session) payload.session = session;

  log("POST", streamAssistUrl());
  const res = await fetch(streamAssistUrl(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken()}`,
      "Content-Type": "application/json",
      "x-goog-user-project": PROJECT,
    },
    body: JSON.stringify(payload),
  });

  const raw = await res.text();
  log("HTTP", res.status, "bytes:", raw.length);
  if (DEBUG) console.error(raw.slice(0, 4000));
  if (!res.ok) {
    throw new Error(`streamAssist returned HTTP ${res.status}: ${raw.slice(0, 1500)}`);
  }

  let text = "";
  let sessionName = session || "";
  let sawFrame = false;

  for (const chunk of topLevelObjects(raw)) {
    let parsed;
    try {
      parsed = JSON.parse(chunk);
    } catch {
      continue;
    }
    sawFrame = true;
    for (const fragment of collectFragments(parsed.answer)) {
      // Guard against a frame resending the accumulated answer.
      if (fragment && !text.endsWith(fragment)) text += fragment;
    }
    const nextSession = parsed.sessionInfo?.session;
    if (nextSession) sessionName = nextSession;
  }

  if (!sawFrame) {
    throw new Error(
      "Could not parse any frames from the StreamAssist response. Raw start: " +
        raw.slice(0, 500),
    );
  }

  return { text: text.trim(), session: sessionName };
}

const server = new McpServer({
  name: "gemini-enterprise",
  version: "1.0.0",
});

server.registerTool(
  "ask_gemini_enterprise",
  {
    title: "Ask Gemini Enterprise",
    description:
      "Ask the Gemini Enterprise (Agentspace) assistant a question and get a " +
      "grounded answer from your enterprise data stores and connected agents. " +
      "Pass the returned session to continue the same conversation.",
    inputSchema: {
      query: z.string().describe("The question to ask the assistant."),
      session: z
        .string()
        .optional()
        .describe(
          "Session resource name from a previous call, to continue the conversation.",
        ),
    },
  },
  async ({ query, session }) => {
    try {
      const { text, session: nextSession } = await streamAssist(query, session);
      const content = [{ type: "text", text: text || "(the assistant returned no answer)" }];
      if (nextSession) content.push({ type: "text", text: `\nsession: ${nextSession}` });
      return { content };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: `Gemini Enterprise call failed: ${err.message}` }],
      };
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
log("ready", { PROJECT, LOCATION, ENGINE, ASSISTANT });
