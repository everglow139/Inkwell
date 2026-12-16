import {
  acceptCompletion,
  autocompletion,
  snippetCompletion,
  nextSnippetField,
  prevSnippetField,
  type Completion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Prec, StateField, type EditorState } from "@codemirror/state";
import { EditorView, keymap, type DecorationSet } from "@codemirror/view";
import { inCode } from "@latentic/live-markdown-core/codemirror/core/codeContext";
import { computeDecorations } from "@latentic/live-markdown-core/codemirror/math/mathPlugin";

const templates = [
  ["frac", "分式", "\\frac{#{1:a}}{#{2:b}}"],
  ["int", "定积分", "\\int_{#{1:a}}^{#{2:b}} #{3:f(x)}\\,\\mathrm{d}#{4:x}"],
  [
    "matrix",
    "2 × 2 矩阵",
    "\\begin{matrix} #{1:a} & #{2:b} \\\\ #{3:c} & #{4:d} \\end{matrix}",
  ],
  [
    "pmatrix",
    "圆括号矩阵",
    "\\begin{pmatrix} #{1:a} & #{2:b} \\\\ #{3:c} & #{4:d} \\end{pmatrix}",
  ],
  [
    "bmatrix",
    "方括号矩阵",
    "\\begin{bmatrix} #{1:a} & #{2:b} \\\\ #{3:c} & #{4:d} \\end{bmatrix}",
  ],
  ["sqrt", "平方根", "\\sqrt{#{1:x}}"],
  ["sum", "求和", "\\sum_{#{1:i=1}}^{#{2:n}} #{3:x_i}"],
  ["prod", "连乘", "\\prod_{#{1:i=1}}^{#{2:n}} #{3:x_i}"],
  ["lim", "极限", "\\lim_{#{1:x} \\to #{2:0}} #{3:f(x)}"],
  [
    "cases",
    "分段函数",
    "\\begin{cases} #{1:x} & #{2:x>0} \\\\ #{3:0} & #{4:x\\le 0} \\end{cases}",
  ],
];
const symbols = [
  "alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω",
  "Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω",
  "infty ∞ partial ∂ nabla ∇ times × cdot ⋅ div ÷ pm ± mp ∓ neq ≠ approx ≈ equiv ≡ leq ≤ geq ≥ propto ∝ sim ∼ simeq ≃ ll ≪ gg ≫ circ ∘ oplus ⊕ otimes ⊗",
  "rightarrow → leftarrow ← leftrightarrow ↔ Rightarrow ⇒ Leftrightarrow ⇔ to → mapsto ↦ implies ⇒ iff ⇔ forall ∀ exists ∃ neg ¬ land ∧ lor ∨ in ∈ notin ∉ subset ⊂ subseteq ⊆ supset ⊃ cup ∪ cap ∩ emptyset ∅",
  "iint ∬ iiint ∭ oint ∮ sin sin cos cos tan tan arcsin arcsin arccos arccos arctan arctan log log ln ln exp exp det det max max min min cdots ⋯ ldots … vdots ⋮ ddots ⋱",
]
  .join(" ")
  .split(" ");
const commands = [...templates];
for (let i = 0; i < symbols.length; i += 2)
  commands.push([symbols[i], symbols[i + 1], "\\" + symbols[i]]);

// Only scan for delimiters after a command prefix, never on ordinary typing.
function insideMath(state: EditorState, pos: number) {
  const { doc } = state;
  const line = doc.lineAt(pos);
  const tree = syntaxTree(state);
  let inline = false,
    display = false;
  for (const m of line.text
    .slice(0, pos - line.from)
    .matchAll(/\\.|\${1,2}/g)) {
    if (!m[0].startsWith("$") || inCode(tree, line.from + m.index!)) continue;
    if (m[0] === "$$") display = !display;
    else inline = !inline;
  }
  if (inline || display) return true;
  let block = false;
  for (let n = line.number - 1; n > 0; n--) {
    const prev = doc.line(n);
    if (
      prev.text.trim() === "$$" &&
      !inCode(tree, prev.from + prev.text.indexOf("$"))
    )
      block = !block;
  }
  return block;
}

function choices(wrap: boolean): Completion[] {
  return commands.map(([name, detail, body]) => {
    const template = wrap ? "$" + body + "$" : body;
    return snippetCompletion(template + "#{0}", {
      label: "\\" + name,
      detail,
      type: body.includes("#{") ? "snippet" : "constant",
    });
  });
}
const bare = choices(true),
  math = choices(false);

function latex(ctx: CompletionContext) {
  if (
    ctx.state.readOnly ||
    !ctx.state.selection.main.empty ||
    ctx.view?.composing
  )
    return null;
  const token = ctx.matchBefore(/\\[a-zA-Z]*$/);
  if (!token) return null;
  const { state } = ctx;
  const tree = ensureSyntaxTree(state, ctx.pos, 20) ?? syntaxTree(state);
  if (inCode(tree, token.from)) return null;
  const before = state.sliceDoc(Math.max(0, token.from - 1), token.from);
  const inside = insideMath(state, token.from);
  if (before === "\\" || (!inside && /[A-Za-z0-9:/]/.test(before))) return null;
  const options = (inside ? math : bare).filter((item) =>
    item.label.startsWith(token.text),
  );
  if (!options.length) return null;
  return { from: token.from, options, filter: false };
}

export const latexCompletion = [
  autocompletion({
    override: [latex],
    activateOnTypingDelay: 60,
    interactionDelay: 0,
    icons: false,
    maxRenderedOptions: 12,
  }),
  Prec.highest(
    keymap.of([
      { key: "Tab", run: acceptCompletion },
      { key: "Tab", run: nextSnippetField, shift: prevSnippetField },
    ]),
  ),
];

// Reuse Live Markdown's KaTeX widgets. Expose only the formula being edited,
// keeping the selection and snippet fields in the original Markdown document.
const formulas = StateField.define<DecorationSet>({
  create: (state) => computeDecorations(state).decorations,
  update(previous, tr) {
    if (!tr.docChanged) return previous;
    let rescan = false;
    tr.changes.iterChangedRanges((a, b, c, d) => {
      previous.between(a, b, () => {
        rescan = true;
      });
      for (const [doc, start, end] of [
        [tr.startState.doc, a, b],
        [tr.newDoc, c, d],
      ] as const) {
        if (
          /[$\x60~]/.test(
            doc.sliceString(doc.lineAt(start).from, doc.lineAt(end).to),
          )
        )
          rescan = true;
      }
    });
    return rescan
      ? computeDecorations(tr.state).decorations
      : previous.map(tr.changes);
  },
});
function visible(state: EditorState) {
  const all = state.field(formulas);
  const { head } = state.selection.main;
  return all.update({
    filterFrom: head,
    filterTo: head,
    filter: (from, to) => head <= from || head >= to,
  });
}

export const editableMath = [
  formulas,
  EditorView.decorations.compute([formulas, "selection"], visible),
  Prec.highest(
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (event.button !== 0 || !(event.target instanceof Element))
          return false;
        const widget = event.target.closest(".cm-math-block,.cm-math-inline");
        if (!widget || widget.closest("table")) return false;
        const pos = view.posAtDOM(widget);
        let anchor: number | undefined;
        view.state.field(formulas).between(pos, pos, (from, to, mark) => {
          if (from !== pos) return;
          const { doc } = view.state;
          if (mark.spec.block) {
            const closing = doc.lineAt(to);
            anchor = doc.line(closing.number - 1).to;
          } else {
            anchor =
              to - (view.state.sliceDoc(from, from + 2) === "$$" ? 2 : 1);
          }
        });
        if (anchor === undefined) return false;
        event.preventDefault();
        view.dispatch({ selection: { anchor } });
        view.focus();
        return true;
      },
    }),
  ),
];
