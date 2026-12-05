import { useState } from "react";
import Editor, { loader, type Monaco } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

loader.config({ monaco });

let prepared = false;

function prepare(instance: Monaco): void {
  if (prepared) {
    return;
  }
  prepared = true;
  instance.editor.defineTheme("bench-well", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "string", foreground: "7DD3A8" },
      { token: "string.key.json", foreground: "93B4FF" },
      { token: "string.value.json", foreground: "7DD3A8" },
      { token: "number", foreground: "F5B971" },
      { token: "keyword", foreground: "C4A5FF" },
      { token: "comment", foreground: "8B97AE" },
      { token: "tag", foreground: "93B4FF" },
      { token: "attribute.name", foreground: "93B4FF" },
    ],
    colors: {
      "editor.background": "#0F131C",
      "editor.foreground": "#E5EAF4",
      "editorLineNumber.foreground": "#566277",
      "editorLineNumber.activeForeground": "#E5EAF4",
      "editor.selectionBackground": "#263148",
      "editorCursor.foreground": "#93B4FF",
      "editor.lineHighlightBackground": "#151B27",
      "editorIndentGuide.background1": "#232A3B",
      "editorWidget.background": "#161B27",
      "editorWidget.border": "#232A3B",
    },
  });
  instance.languages.register({ id: "xml" });
  instance.languages.setMonarchTokensProvider("xml", {
    tokenizer: {
      root: [
        [/<!--/, "comment", "@comment"],
        [/<\/?[\w:.-]*/, "tag"],
        [/[\w:.-]+(?=\s*=)/, "attribute.name"],
        [/".*?"/, "string"],
        [/'.*?'/, "string"],
        [/[/?]>/, "tag"],
      ],
      comment: [
        [/-->/, "comment", "@pop"],
        [/./, "comment"],
      ],
    },
  } as monaco.languages.IMonarchLanguage);
}

export function WellEditor({
  label,
  language,
  value,
  onChange,
  status,
  fill = false,
  readOnly = false,
  onFormat,
}: {
  label: string;
  language: string;
  value: string;
  onChange: (value: string) => void;
  status: string;
  fill?: boolean;
  readOnly?: boolean;
  onFormat?: () => void;
}) {
  const [pos, setPos] = useState({ line: 1, column: 1 });
  const invalid = status !== "" && !status.startsWith("Valid");
  return (
    <div className={fill ? "well-block fill" : "well-block"}>
      {!fill && <div className="row-label">{label}</div>}
      <div className="well">
        <div className={fill ? "well-fill" : undefined}>
        <Editor
          height={fill ? "100%" : "280px"}
          language={language}
          theme="bench-well"
          value={value}
          beforeMount={prepare}
          onMount={(editor) => {
            editor.onDidChangeCursorPosition((event) => {
              setPos({ line: event.position.lineNumber, column: event.position.column });
            });
          }}
          onChange={(next) => onChange(next ?? "")}
          options={{
            fontFamily: '"JetBrains Mono", "Cascadia Mono", "SF Mono", Consolas, ui-monospace, monospace',
            fontSize: 13,
            lineHeight: 20,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            wordWrap: "off",
            tabSize: 2,
            insertSpaces: true,
            padding: { top: 16, bottom: 16 },
            automaticLayout: true,
            ariaLabel: label,
            overviewRulerLanes: 0,
            readOnly,
            domReadOnly: readOnly,
          }}
        />
        </div>
        <div className="well-status" role="status">
          <span className="mono">
            Ln {pos.line}, Col {pos.column}
          </span>
          <span className="well-actions">
            {onFormat && (
              <button type="button" onClick={onFormat} disabled={readOnly}>
                Format
              </button>
            )}
            <span className={invalid ? "bad" : undefined}>{status}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
