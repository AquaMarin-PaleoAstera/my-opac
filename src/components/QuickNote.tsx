import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from '../lib/hooks';

interface Props {
  /** 見出し（例：感想・内容メモ） */
  title: string;
  value: string | null;
  /** 未入力時の案内文 */
  emptyText: string;
  /** 未入力時のボタン（例：感想を入力） */
  addLabel: string;
  /** 入力済み時のボタン（例：感想を編集） */
  editLabel: string;
  placeholder?: string;
  /** 補足（見出しの下の小さな説明） */
  hint?: string;
  /** 部分更新の保存関数。書誌など他の項目には触れないこと */
  onSave: (text: string | null) => Promise<void>;
  rows?: number;
  className?: string;
  /** 見出しの下に置く追加の部品（例：星評価） */
  top?: ReactNode;
}

/**
 * 「編集」ボタンを開かなくても、その場で入力・追記・保存できる単独のメモ欄。
 * Ctrl+Enter / ⌘+Enter で保存、Esc でキャンセル。
 */
export function QuickNote({ title, value, emptyText, addLabel, editLabel, placeholder, hint, onSave, rows = 6, className = '', top }: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) {
      const el = areaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }, [editing]);

  const start = () => {
    setText(value ?? '');
    setEditing(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSave(text.trim() === '' ? null : text);
      setEditing(false);
      toast(`${title}を保存しました`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    if (text !== (value ?? '') && !confirm('入力中の内容は保存されません。キャンセルしますか？')) return;
    setEditing(false);
  };

  return (
    <section className={`card p-4 ${className}`}>
      <h2 className="section-title flex items-center gap-2">
        <span className="min-w-0 flex-1">{title}</span>
        {!editing && value && (
          <button type="button" className="btn shrink-0 px-2 py-0.5 text-xs font-normal" onClick={start}>
            ✏️ {editLabel}
          </button>
        )}
      </h2>
      {hint && <p className="-mt-1 mb-2 text-[11px] text-slate-400">{hint}</p>}
      {top}

      {editing ? (
        <div className="space-y-2">
          <textarea
            ref={areaRef}
            className="input min-h-32 text-base sm:text-sm"
            rows={rows}
            value={text}
            placeholder={placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void save();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
          />
          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-slate-400 sm:inline">Ctrl+Enter（Macは ⌘+Enter）で保存</span>
            <button type="button" className="btn ml-auto" onClick={cancel} disabled={saving}>
              キャンセル
            </button>
            <button type="button" className="btn btn-primary px-5" onClick={() => void save()} disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      ) : value ? (
        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-slate-800">{value}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-slate-400">{emptyText}</p>
          <button type="button" className="btn py-1 text-xs" onClick={start}>
            ＋ {addLabel}
          </button>
        </div>
      )}
    </section>
  );
}
