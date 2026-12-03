import React, { useState } from 'react';
import type { AssetDef } from '@lofi/shared';
import { saveAssetToStudio } from './assetFormModel';
import {
  BULK_LARGE_BYTES,
  bulkAssetBytes,
  formatBulkJson,
  formatBulkPrompt,
  planBulkImport,
  type BulkPlan,
} from './bulkAssets';
import { studioPanelStyles } from './CatalogPlaceholderShell';

export interface BulkPanelProps {
  assets: readonly AssetDef[];
  fetchFn?: typeof fetch;
  onSaved: (saved: AssetDef[]) => Promise<void> | void;
}

const textareaStyle: React.CSSProperties = {
  width: '100%',
  height: 160,
  boxSizing: 'border-box',
  fontFamily: 'monospace',
  fontSize: 12,
  background: '#14161a',
  color: '#e3dac9',
  border: '1px solid #3b404a',
};

/** Export many assets as one JSON array and import the edited array back. */
export const BulkPanel: React.FC<BulkPanelProps> = ({ assets, fetchFn, onSaved }) => {
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(assets.filter((a) => bulkAssetBytes(a) <= BULK_LARGE_BYTES).map((a) => a.id))
  );
  const [exportText, setExportText] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [plan, setPlan] = useState<BulkPlan | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = assets.filter((a) => picked.has(a.id));
  const totalKb = Math.ceil(selected.reduce((sum, a) => sum + bulkAssetBytes(a), 0) / 1024);

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
    setExportText(null);
  };

  const handleCopy = async () => {
    const text = formatBulkPrompt(selected);
    try {
      await navigator.clipboard.writeText(text);
      setExportText(null);
      setMessage(`Copied ${selected.length} assets`);
    } catch {
      // The Clipboard API is unavailable over plain http on a LAN address
      setExportText(text);
      setMessage('Select the text and copy it');
    }
  };

  const handleDownload = () => {
    const url = URL.createObjectURL(new Blob([formatBulkJson(selected)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'assets.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = async () => {
    if (!plan?.ok) return;
    setBusy(true);
    const saved: AssetDef[] = [];
    try {
      for (const change of plan.changes) {
        const result = await saveAssetToStudio({
          def: change.def,
          originalDef: change.original,
          fetchFn,
        });
        if (!result.ok) throw new Error(`${change.def.id}: ${result.error}`);
        saved.push(result.def);
      }
      setMessage(`Saved ${saved.length} assets`);
      setReply('');
      setPlan(null);
    } catch (err) {
      setMessage(`Saved ${saved.length}, then failed on ${(err as Error).message}`);
    } finally {
      setBusy(false);
      if (saved.length > 0) await onSaved(saved);
    }
  };

  return (
    <section style={studioPanelStyles.card}>
      <h3 style={studioPanelStyles.sectionTitle}>Bulk edit</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
        {assets.map((a) => (
          <label key={a.id}>
            <input type="checkbox" checked={picked.has(a.id)} onChange={() => toggle(a.id)} /> {a.id} (
            {Math.ceil(bulkAssetBytes(a) / 1024)} KB)
          </label>
        ))}
      </div>
      <p style={studioPanelStyles.muted}>
        {selected.length} selected, about {totalKb} KB. If the reply gets cut off, select fewer.
      </p>
      <button type="button" style={studioPanelStyles.button} disabled={selected.length === 0} onClick={() => void handleCopy()}>
        Copy for Gemini
      </button>{' '}
      <button type="button" style={studioPanelStyles.button} disabled={selected.length === 0} onClick={handleDownload}>
        Download JSON
      </button>
      {exportText !== null && <textarea aria-label="Bulk export" readOnly value={exportText} style={textareaStyle} />}

      <textarea
        aria-label="Bulk reply"
        placeholder="Paste Gemini's reply here"
        value={reply}
        onChange={(e) => {
          setReply(e.target.value);
          setPlan(null);
          setMessage(null);
        }}
        spellCheck={false}
        style={{ ...textareaStyle, marginTop: 10 }}
      />
      <button
        type="button"
        style={studioPanelStyles.button}
        disabled={!reply.trim()}
        onClick={() => setPlan(planBulkImport(reply, assets))}
      >
        Check reply
      </button>

      {plan && !plan.ok && (
        <div role="alert" style={studioPanelStyles.errorBox}>
          {plan.error}
        </div>
      )}
      {plan?.ok && (
        <div style={{ fontSize: 12 }}>
          <p>
            Changed: {plan.changes.map((c) => (c.original ? c.def.id : `${c.def.id} (new)`)).join(', ') || 'none'}
            {plan.unchanged.length > 0 && ` · unchanged: ${plan.unchanged.length}`}
          </p>
          {plan.errors.length > 0 && (
            <div role="alert" style={studioPanelStyles.errorBox}>
              Skipped:
              {plan.errors.map((error) => (
                <div key={error}>{error}</div>
              ))}
            </div>
          )}
          <button
            type="button"
            style={studioPanelStyles.button}
            disabled={busy || plan.changes.length === 0}
            onClick={() => void handleSave()}
          >
            Save {plan.changes.length} changed
          </button>
        </div>
      )}
      {message && <div role="status">{message}</div>}
    </section>
  );
};
