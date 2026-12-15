#!/usr/bin/env python3
"""Generate a standalone HTML label sheet for the 20-answer judge-human eval.

Usage:
    python evals/make_label_sheet.py

Open evals/label_sheet.html in a browser, rate every answer on all four
dimensions before looking at judge predictions, then click "Download JSON"
and save the file as evals/human_labels.json.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "evals" / "fixtures" / "judge_answers.json"
OUT = ROOT / "evals" / "label_sheet.html"

DIMENSIONS = [
    ("structure", "Structure", "Clear situation, task, action, result; easy to follow"),
    ("specificity", "Specificity", "Concrete details, numbers, examples and ownership"),
    ("communication", "Communication", "Clear, concise and easy to understand"),
    ("evidence", "Evidence", "Claims supported by outcomes, metrics or examples"),
]


def main() -> None:
    answers = json.loads(FIXTURES.read_text())
    cards = []
    for item in answers:
        rows = []
        for key, label, help_text in DIMENSIONS:
            options = "".join(
                f'<option value="{n}"{" selected" if n == 3 else ""}>{n}</option>'
                for n in range(1, 6)
            )
            rows.append(
                f"""
                <div class="dim">
                  <div>
                    <strong>{label}</strong>
                    <small>{help_text}</small>
                  </div>
                  <select data-answer="{item['id']}" data-dimension="{key}">{options}</select>
                </div>"""
            )
        cards.append(
            f"""
            <article class="card">
              <header>
                <span class="id">{item['id']}</span>
                <h2>{item['question']}</h2>
              </header>
              <p class="answer">{item['answer']}</p>
              <div class="dims">{''.join(rows)}</div>
            </article>"""
        )

    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PresentIQ — Human Label Sheet</title>
<style>
  :root {{ color-scheme: dark; }}
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; background: #0c0c0c; color: #f4f4f2; font: 15px/1.55 system-ui, -apple-system, sans-serif; }}
  .wrap {{ max-width: 860px; margin: 0 auto; padding: 2rem 1rem 6rem; }}
  h1 {{ font-size: 1.7rem; margin: 0 0 .4rem; }}
  .intro {{ color: #b8b3ad; margin: 0 0 1.25rem; }}
  .note {{ background: #1a1a19; border: 1px solid #3a322b; border-left: 4px solid #f59e0b; padding: .85rem 1rem; border-radius: 10px; color: #e9d8c5; font-size: .9rem; margin-bottom: 1.5rem; }}
  .bar {{ position: sticky; top: 0; z-index: 10; background: rgba(12,12,12,.92); backdrop-filter: blur(10px); padding: .8rem 0; display: flex; gap: .6rem; align-items: center; border-bottom: 1px solid #2a2725; flex-wrap: wrap; }}
  button {{ background: linear-gradient(135deg, #f97316, #fbbf24); color: #16110b; border: 0; border-radius: 9px; padding: .55rem .95rem; font-weight: 700; cursor: pointer; }}
  button.secondary {{ background: #242220; color: #f4f4f2; border: 1px solid #3a3531; }}
  .progress {{ margin-left: auto; color: #c7c1b9; font-size: .85rem; }}
  .card {{ background: #171615; border: 1px solid #2e2b28; border-radius: 14px; padding: 1.1rem 1.2rem; margin-top: 1rem; }}
  header {{ display: flex; gap: .6rem; align-items: baseline; }}
  .id {{ background: #f97316; color: #16110b; font-weight: 700; border-radius: 6px; padding: .1rem .45rem; font-size: .75rem; }}
  h2 {{ font-size: 1rem; margin: 0; }}
  .answer {{ background: #0f0f0e; border: 1px solid #2a2725; border-radius: 9px; padding: .8rem .9rem; color: #e7e2db; }}
  .dims {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: .6rem; margin-top: .8rem; }}
  .dim {{ display: flex; justify-content: space-between; align-items: center; gap: .6rem; background: #11100f; border: 1px solid #2a2725; border-radius: 9px; padding: .5rem .65rem; }}
  .dim strong {{ display: block; font-size: .85rem; }}
  .dim small {{ display: block; color: #9d968e; font-size: .7rem; line-height: 1.3; }}
  select {{ background: #1f1d1b; color: #fff; border: 1px solid #4a433d; border-radius: 7px; padding: .35rem .45rem; font-size: .9rem; }}
  footer {{ color: #9d968e; font-size: .8rem; margin-top: 2rem; }}
</style>
</head>
<body>
<div class="wrap">
  <h1>PresentIQ — human rubric labels</h1>
  <p class="intro">Rate all 20 answers on each dimension (1 = weak, 5 = excellent) from the transcript alone. Use the same rubric definitions the judge receives.</p>
  <div class="note">Important: fill these labels <strong>before</strong> opening any judge prediction files. Otherwise the judge-human agreement number is biased and should not be reported.</div>
  <div class="bar">
    <button id="download" type="button">Download human_labels.json</button>
    <button id="reset" class="secondary" type="button">Reset</button>
    <span class="progress" id="progress"></span>
  </div>
  <div id="cards">{''.join(cards)}</div>
  <footer>Rubric: structure, specificity, communication, evidence — 1 to 5. Labels are saved in your browser's localStorage while you work.</footer>
</div>
<script>
const STORAGE_KEY = "presentiq-human-labels-v1";
const answers = {json.dumps([a["id"] for a in answers])};
const selects = [...document.querySelectorAll("select[data-answer]")];
function collect() {{
  const out = {{}};
  for (const id of answers) out[id] = {{}};
  for (const s of selects) {{
    out[s.dataset.answer][s.dataset.dimension] = Number(s.value);
  }}
  return out;
}}
function updateProgress() {{
  const total = selects.length;
  const done = selects.filter(s => s.value !== "").length;
  document.getElementById("progress").textContent = `${{done}} / ${{total}} filled`;
}}
function save() {{
  localStorage.setItem(STORAGE_KEY, JSON.stringify(collect()));
  updateProgress();
}}
function load() {{
  try {{
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved) return;
    for (const s of selects) {{
      const value = saved[s.dataset.answer]?.[s.dataset.dimension];
      if (value) s.value = String(value);
    }}
  }} catch {{}}
}}
load();
updateProgress();
selects.forEach(s => s.addEventListener("change", save));
document.getElementById("reset").addEventListener("click", () => {{
  localStorage.removeItem(STORAGE_KEY);
  selects.forEach(s => s.value = "3");
  updateProgress();
}});
document.getElementById("download").addEventListener("click", () => {{
  const payload = {{
    _instructions: "Human labels filled before reviewing judge predictions. Do not edit after seeing judge output.",
    answers: collect(),
  }};
  const blob = new Blob([JSON.stringify(payload, null, 2)], {{ type: "application/json" }});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "human_labels.json";
  a.click();
  URL.revokeObjectURL(a.href);
}});
</script>
</body>
</html>
"""
    OUT.write_text(html)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
