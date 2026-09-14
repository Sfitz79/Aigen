import fs from 'node:fs';
import path from 'node:path';

const PUNCTUATION_RE = /[.!?;:\u3002\uff01\uff1f\u3001\u3010\u3011\uff0c]+/;

function padTime(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const ms = Math.round((totalSeconds - Math.floor(totalSeconds)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function textToSrt(text, { duration, wordsPerMinute = 150, maxCharsPerLine = 42 } = {}) {
  const sentences = text
    .replace(/\n+/g, ' ')
    .split(PUNCTUATION_RE)
    .map((s) => s.trim())
    .filter(Boolean);

  if (!sentences.length) return '';

  const totalChars = sentences.reduce((sum, s) => sum + s.length, 0);
  const totalDuration = duration || (totalChars / (wordsPerMinute * 5)) * 60;
  let elapsed = 0;

  const srtLines = [];
  sentences.forEach((sentence, i) => {
    const proportion = sentence.length / totalChars;
    const segDuration = proportion * totalDuration;
    const start = elapsed;
    const end = elapsed + segDuration;
    elapsed = end;

    const wrapped = wrapText(sentence, maxCharsPerLine);
    srtLines.push(`${i + 1}\n${padTime(start)} --> ${padTime(end)}\n${wrapped}\n`);
  });

  return srtLines.join('\n');
}

export function wrapText(text, maxChars = 42) {
  if (text.length <= maxChars) return text;
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && (line.length + 1 + word.length) > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

export function parseSrt(srtText) {
  const blocks = srtText.trim().split(/\n\n+/);
  return blocks.map((block) => {
    const lines = block.split('\n');
    if (lines.length < 3) return null;
    const index = parseInt(lines[0], 10);
    const timeLine = lines[1];
    const text = lines.slice(2).join('\n');
    const match = timeLine.match(
      /(\d{2}:\d{2}:\d{2}[,\.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,\.]\d{3})/
    );
    if (!match || isNaN(index)) return null;
    return { index, startTime: match[1].replace(',', '.'), endTime: match[2].replace(',', '.'), text };
  }).filter(Boolean);
}

export function srtToAss(srtText, opts = {}) {
  const {
    fontSize = 20,
    fontFamily = 'Arial',
    primaryColour = '&H00FFFFFF',
    outlineColour = '&H00000000',
    outline = 2,
    shadow = 0,
    position = 'bottom',
    marginV = 30,
    alignment = 2,
  } = opts;

  const posMap = { top: 8, center: 5, bottom: 2 };
  const align = posMap[position] || alignment;

  const events = parseSrt(srtText).map((cue) => {
    const style = `\\pos(0,0)\\an${align}\\fs${fontSize}\\fn${fontFamily}\\4c${primaryColour}\\3c${outlineColour}\\bord${outline}\\shad${shadow}`;
    return `Dialogue: 0,${cue.startTime.replace('.', ',')},${cue.endTime.replace('.', ',')},Default,,0,0,0,,{${style}}${cue.text.replace(/\n/g, '\\N')}`;
  });

  const header = `[Script Info]
Title: Aigen Subtitles
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontFamily},${fontSize},${primaryColour},&H000000FF,${outlineColour},&H80000000,0,0,0,0,100,100,0,0,${outline > 0 ? 1 : 3},${outline},${shadow},2,10,10,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  return header + events.join('\n') + '\n';
}

export function estimateDuration(text, { wordsPerMinute = 150, charsPerSecond = null } = {}) {
  if (charsPerSecond) return text.length / charsPerSecond;
  const words = text.split(/\s+/).length;
  return (words / wordsPerMinute) * 60;
}

export function generateSrtWithTimestamps(segments) {
  return segments.map((seg, i) => {
    return `${i + 1}\n${padTime(seg.start)} --> ${padTime(seg.end)}\n${seg.text}\n`;
  }).join('\n');
}

export function mergeAdjacentCues(cues, maxGap = 0.3) {
  if (!cues.length) return cues;
  const merged = [cues[0]];
  for (let i = 1; i < cues.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = cues[i];
    const prevEnd = timeToSeconds(prev.endTime);
    const currStart = timeToSeconds(curr.startTime);
    if (currStart - prevEnd <= maxGap && prev.text.length + curr.text.length < 100) {
      prev.endTime = curr.endTime;
      prev.text += ' ' + curr.text;
    } else {
      merged.push({ ...curr });
    }
  }
  return merged.map((c, i) => ({ ...c, index: i + 1 }));
}

function timeToSeconds(timeStr) {
  const parts = timeStr.replace(',', '.').split(':');
  return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
}

export function writeSrtFile(srtText, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, srtText, 'utf8');
  return outPath;
}
