import { EditorView, Decoration, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { Extension, Range } from '@codemirror/state';
import { getIndentUnit } from '@codemirror/language';
import type { EditorOptions } from '../stores/editorOptions';
import { readScopes } from './readScopes';

export function scopeFeatures(options: EditorOptions): Extension {
  if (!options.guides && !options.active && !options.sticky) return [];
  const plugin = ViewPlugin.fromClass(class {
    data: ReturnType<typeof readScopes>;
    decorations = Decoration.none;
    header = document.createElement('button');
    target = 0;
    constructor(readonly view: EditorView) {
      this.data = readScopes(view.state.doc, view.state.tabSize, getIndentUnit(view.state));
      this.draw();
      this.header.hidden = true;
      if (!options.sticky) return;
      this.header.className = 'cm-functionHeader';
      this.header.type = 'button';
      this.header.onclick = () => {
        view.dispatch({ selection: { anchor: this.target },
          effects: EditorView.scrollIntoView(this.target, { y: 'start', yMargin: 4 }) });
        view.focus();
      };
      view.dom.append(this.header);
      view.scrollDOM.addEventListener('scroll', this.measure);
      this.measure();
    }
    destroy() {
      this.view.scrollDOM.removeEventListener('scroll', this.measure);
      this.header.remove();
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.data = readScopes(update.state.doc, update.state.tabSize, getIndentUnit(update.state));
      if (update.docChanged || update.viewportChanged || update.selectionSet) this.draw();
      if (options.sticky && (update.docChanged || update.geometryChanged || update.viewportChanged)) this.measure();
    }
    measure = () => {
      this.view.requestMeasure({
        key: this,
        read: view => {
          const top = view.scrollDOM.scrollTop - view.documentPadding.top;
          const first = view.state.doc.lineAt(view.lineBlockAtHeight(Math.max(0, top)).from).number;
          const scope = this.data.scopes.find(s => s.word === 'function' && s.start < first && s.end >= first);
          if (!scope) return;
          const line = view.state.doc.line(scope.start);
          return { text: line.text.trim(), from: scope.from, number: scope.start,
            top: view.scrollDOM.offsetTop, left: view.contentDOM.offsetLeft };
        },
        write: info => {
          this.header.hidden = !info;
          if (!info) return;
          this.target = info.from;
          this.header.style.top = info.top + 'px';
          this.header.style.paddingLeft = info.left + 4 + 'px';
          const text = info.number + '   ' + info.text;
          if (this.header.textContent !== text) this.header.textContent = text;
        },
      });
    };
    draw() {
      const { state, viewport } = this.view;
      const { doc } = state;
      const { scopes, widths } = this.data;
      const current = doc.lineAt(state.selection.main.head).number;
      const active = options.active && scopes.find(s => s.start <= current && current <= s.end);
      const marks: Range<Decoration>[] = [];
      const unit = getIndentUnit(state);
      const last = doc.lineAt(viewport.to).number;
      for (let n = doc.lineAt(viewport.from).number; n <= last; n++) {
        const line = doc.line(n);
        const backgrounds: string[] = [];
        const inside = active && n > active.start && (n < active.end || active.closer === undefined);
        if (active && inside && (widths[n] > active.indent || !line.text.trim())) {
          const color = options.activeColor;
          backgrounds.push(`linear-gradient(${color},${color}) calc(4px + ${active.indent}ch) 0 / 2px 100% no-repeat`);
        }
        if (options.guides && widths[n] >= unit) {
          const color = options.guideColor + '55';
          const width = Math.floor(widths[n] / unit) * unit;
          backgrounds.push(`repeating-linear-gradient(to right,${color} 0 1px,transparent 1px ${unit}ch) 4px 0 / ${width}ch 100% no-repeat`);
        }
        if (backgrounds.length) {
          marks.push(Decoration.line({ attributes: { style: '--scope-lines: ' + backgrounds.join(',') },
            class: 'cm-indentGuides' }).range(line.from));
        }
      }
      if (active) {
        const mark = Decoration.mark({ class: 'cm-scopeKeyword' });
        marks.push(mark.range(active.from, active.from + active.word.length));
        if (active.closer !== undefined) marks.push(mark.range(active.closer, active.closer + (active.word === 'repeat' ? 5 : 3)));
      }
      this.decorations = Decoration.set(marks, true);
    }
  }, { decorations: value => value.decorations });
  return [plugin, EditorView.scrollMargins.of(view => ({
    top: view.plugin(plugin)?.header.hidden === false ? view.defaultLineHeight + 4 : 0,
  })), EditorView.theme({
    '.cm-indentGuides': { position: 'relative' },
    '.cm-indentGuides::before': {
      content: '""', position: 'absolute', inset: '0', pointerEvents: 'none',
      background: 'var(--scope-lines)',
    },
    '.cm-scopeKeyword': {
      backgroundColor: options.activeColor + '30', borderRadius: '3px',
      boxShadow: 'inset 0 -2px ' + options.activeColor,
    },
    '.cm-functionHeader': {
      position: 'absolute', left: '0', width: '100%', zIndex: '12', textAlign: 'left',
      fontFamily: 'var(--font-mono)', lineHeight: '1.4', whiteSpace: 'pre', cursor: 'pointer',
      overflow: 'hidden', textOverflow: 'ellipsis', padding: '2px 12px',
      backgroundColor: 'var(--bg-editor)', color: 'var(--text-primary)',
      borderBottom: '1px solid var(--border-color)', boxShadow: '0 3px 6px #0002',
    },
    '.cm-functionHeader:hover': { color: 'var(--accent)' },
  })];
}
