import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Bold, Eye, Heading2, Italic, List, Pencil } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';

export function MarkdownEditor({
  id,
  value = '',
  onChange,
  placeholder = 'Condition, provenance, included accessories...',
  rows = 5,
}) {
  const [preview, setPreview] = useState(false);
  const textareaRef = useRef(null);

  const wrapSelection = (before, after = before, fallback = 'text') => {
    const el = textareaRef.current;
    if (!el) {
      onChange?.(`${value}${before}${fallback}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange?.(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + before.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <div className="rounded-xl border border-input bg-background overflow-hidden mt-1.5">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-border bg-muted/30">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            disabled={preview}
            aria-label="Bold"
            title="Bold"
            onClick={() => wrapSelection('**', '**', 'bold')}
          >
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            disabled={preview}
            aria-label="Italic"
            title="Italic"
            onClick={() => wrapSelection('*', '*', 'italic')}
          >
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            disabled={preview}
            aria-label="Heading"
            title="Heading"
            onClick={() => wrapSelection('\n## ', '\n', 'Highlights')}
          >
            <Heading2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            disabled={preview}
            aria-label="Bullet list"
            title="Bullet list"
            onClick={() => wrapSelection('\n- ', '', 'Item detail')}
          >
            <List className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setPreview(false)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition ${
              !preview ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            }`}
          >
            <Pencil className="h-3 w-3" /> Write
          </button>
          <button
            type="button"
            onClick={() => setPreview(true)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition ${
              preview ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
            }`}
          >
            <Eye className="h-3 w-3" /> Preview
          </button>
        </div>
      </div>

      {preview ? (
        <div className="p-3 min-h-[120px] text-sm text-foreground space-y-2 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_p]:leading-relaxed">
          {value.trim() ? (
            <ReactMarkdown>{value}</ReactMarkdown>
          ) : (
            <p className="text-muted-foreground italic">Nothing to preview yet.</p>
          )}
        </div>
      ) : (
        <Textarea
          ref={textareaRef}
          id={id}
          rows={rows}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder={placeholder}
          className="border-0 rounded-none focus-visible:ring-0 resize-y"
        />
      )}
    </div>
  );
}
