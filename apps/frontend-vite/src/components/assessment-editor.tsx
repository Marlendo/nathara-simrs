/**
 * @file assessment-editor.tsx
 * @path apps/frontend-vite/src/components/assessment-editor.tsx
 * @description [SA-SIMRS-0036 / SA-SIMRS-0038] Editor WYSIWYG TipTap reusable
 * (lazy chunk) untuk kolom tunggal "Isi RME". Schema dibatasi StarterKit v3
 * (heading H2; tanpa link/code/codeBlock/strike/blockquote/horizontalRule)
 * + Placeholder. Toolbar 7 tombol; batas 4000 UTF-16 (teks terbaca & HTML
 * tersanitasi). Prop `initialHtml` opsional meng-seed draft existing lewat
 * sanitizer tunggal.
 */

import { Placeholder } from "@tiptap/extensions/placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  Underline
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ASSESSMENT_MAX_LENGTH,
  sanitizeAssessmentHtml,
  validateAssessmentValue
} from "@/lib/assessment-html";
import type { AssessmentEditorValue } from "@/lib/assessment-html";
import type { Editor } from "@tiptap/react";
import type { ComponentType } from "react";

interface ToolbarItem {
  label: string;
  icon: ComponentType<{ className?: string }>;
  isActive: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

const TOOLBAR: ToolbarItem[] = [
  {
    label: "Paragraf",
    icon: Pilcrow,
    isActive: (editor) => editor.isActive("paragraph"),
    run: (editor) => editor.chain().focus().setParagraph().run()
  },
  {
    label: "Judul",
    icon: Heading2,
    isActive: (editor) => editor.isActive("heading", { level: 2 }),
    run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run()
  },
  {
    label: "Tebal",
    icon: Bold,
    isActive: (editor) => editor.isActive("bold"),
    run: (editor) => editor.chain().focus().toggleBold().run()
  },
  {
    label: "Miring",
    icon: Italic,
    isActive: (editor) => editor.isActive("italic"),
    run: (editor) => editor.chain().focus().toggleItalic().run()
  },
  {
    label: "Garis bawah",
    icon: Underline,
    isActive: (editor) => editor.isActive("underline"),
    run: (editor) => editor.chain().focus().toggleUnderline().run()
  },
  {
    label: "Daftar titik",
    icon: List,
    isActive: (editor) => editor.isActive("bulletList"),
    run: (editor) => editor.chain().focus().toggleBulletList().run()
  },
  {
    label: "Daftar nomor",
    icon: ListOrdered,
    isActive: (editor) => editor.isActive("orderedList"),
    run: (editor) => editor.chain().focus().toggleOrderedList().run()
  }
];

interface AssessmentEditorProps {
  disabled?: boolean;
  /** [SA-SIMRS-0038 §3.1] Isi awal opsional (draft existing), selalu disanitasi. */
  initialHtml?: string;
  onChange: (value: AssessmentEditorValue) => void;
}

export default function AssessmentEditor({
  disabled = false,
  initialHtml = "",
  onChange
}: AssessmentEditorProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [value, setValue] = useState<AssessmentEditorValue>(() => validateAssessmentValue("", ""));

  const emit = (instance: Editor) => {
    const next = validateAssessmentValue(
      instance.getText(),
      sanitizeAssessmentHtml(instance.getHTML())
    );
    setValue(next);
    onChangeRef.current(next);
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2] },
        link: false,
        code: false,
        codeBlock: false,
        strike: false,
        blockquote: false,
        horizontalRule: false
      }),
      Placeholder.configure({ placeholder: "Tulis asesmen\u2026" })
    ],
    content: sanitizeAssessmentHtml(initialHtml),
    editable: !disabled,
    immediatelyRender: false,
    onUpdate: ({ editor: instance }) => emit(instance)
  });

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    if (editor) emit(editor);
  }, [editor]);

  // [DEV-SIMRS-0071] Counter membaca panjang teks terbaca: editor kosong
  // (`<p></p>`) = 0 karakter, bukan 7 karakter markup HTML. Batas ≤4000
  // untuk teks & HTML tersanitasi tetap dijaga oleh `validateAssessmentValue`.
  const shownLength = value.textLength;

  return (
    <div className="space-y-2" data-assessment-editor="">
      <div
        className="flex flex-wrap items-center gap-1 rounded-t-control border border-input bg-muted/30 px-2 py-1"
        role="toolbar"
        aria-label="Format asesmen"
      >
        {TOOLBAR.map(({ label, icon: Icon, isActive, run }) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-pressed={Boolean(editor && isActive(editor))}
            disabled={!editor || disabled}
            title={label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (editor) run(editor);
            }}
          >
            <Icon className="size-4" />
          </Button>
        ))}
      </div>
      <div className="rounded-b-control border border-t-0 border-input bg-background">
        <EditorContent
          editor={editor}
          className="assessment-editor-content [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h2]:text-base [&_h2]:font-semibold [&_p]:my-1"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={value.overLimit ? "font-medium text-destructive" : "text-muted-foreground"}>
          {shownLength}/{ASSESSMENT_MAX_LENGTH} karakter
        </span>
        {value.overLimit ? (
          <p role="alert" className="font-medium text-destructive">
            Asesmen terlalu panjang — kurangi isi asesmen (maksimal {ASSESSMENT_MAX_LENGTH} karakter).
          </p>
        ) : null}
      </div>
    </div>
  );
}
