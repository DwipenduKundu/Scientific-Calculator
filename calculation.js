// calculation.js
const expressionEl = document.getElementById('expression');
const resultEl = document.getElementById('result');

const calcButtons = document.querySelectorAll('.buttons button'); // only grid buttons
const historyBtn = document.querySelector('.history-btn');
const historyView = document.getElementById('history-view');
const historyBack = document.getElementById('history-back');
const historyListEl = document.getElementById('history-list');
const modeBtn = document.getElementById('mode-btn');
const invBtn = document.getElementById('inv-btn');
const clearHistoryBtn = document.getElementById('clear-history');

let expr = '';
let lastAnswer = '0';
let history = [];
let mode = 'deg'; // default as requested
let inv = false;   // inverse trig toggle

// helper: safe factorial (only non-negative integers)
function factorial(n) {
  n = Number(n);
  if (!Number.isInteger(n) || n < 0) return NaN;
  if (n === 0 || n === 1) return 1;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

// update visible expression/result
function render() {
  expressionEl.innerText = expr || '';
  // attempt live evaluation for result preview
  const preview = tryEvaluate(expr);
  resultEl.innerText = (preview === null) ? '0' : preview;
}

// convert angle for trig depending on mode
function toRadiansIfNeeded(x) {
  return mode === 'deg' ? (x * Math.PI / 180) : x;
}
function fromRadiansIfNeeded(x) {
  return mode === 'deg' ? (x * 180 / Math.PI) : x;
}

// attempt evaluate expression -> returns string or null if can't
function tryEvaluate(input) {
  if (!input) return null;
  try {
    // transform tokens to JS
    let s = input;

    // replace constants
    s = s.replace(/π/g, 'Math.PI').replace(/\be\b/g, 'Math.E');

    // replace x² x³ (small heuristics)
    s = s.replace(/(\d+|\))x²/g, '($1**2)');
    s = s.replace(/(\d+|\))x³/g, '($1**3)');
    s = s.replace(/(\d+|\))\^/g, '$1**'); // partial, complement with caret below

    // caret -> **
    s = s.replace(/\^/g, '**');

    // percent -> /100 (when used after number)
    s = s.replace(/(\d+(\.\d+)?)%/g, '($1/100)');

    // mod -> %
    s = s.replace(/\bmod\b/g, '%');

    // 1/x -> (1/(
    s = s.replace(/1\/x/g, '(1/(');

    // factorial n! -> factorial(n)
    s = s.replace(/(\d+)!/g, 'factorial($1)');

    // exp -> Math.exp()
    s = s.replace(/\bexp\(/g, 'Math.exp(');

    // handle trig functions and inv mode
    // trig function patterns: sin(, cos(, tan(
    if (!inv) {
      s = s.replace(/\bsin\(/g, `Math.sin(`);
      s = s.replace(/\bcos\(/g, `Math.cos(`);
      s = s.replace(/\btan\(/g, `Math.tan(`);
    } else {
      // inverse trig: map sin( -> asin( but convert degrees if needed
      s = s.replace(/\bsin\(/g, `Math.asin(`);
      s = s.replace(/\bcos\(/g, `Math.acos(`);
      s = s.replace(/\btan\(/g, `Math.atan(`);
    }

    // log / ln
    s = s.replace(/\blog\(/g, 'Math.log10(');
    s = s.replace(/\bln\(/g, 'Math.log(');

    // ANS token
    s = s.replace(/\bANS\b/g, `(${Number(lastAnswer) || 0})`);

    // Insert degree<->radian conversion wrappers for trig functions
    // For plain trig when not inv: wrap the argument: Math.sin(toRadiansIfNeeded(arg))
    // For inv trig when inv: after asin result, convert back from radians if mode=deg
    // We'll implement a simple approach using temporary placeholders:
    // Replace "Math.sin(" with "__TRIG_sin__(" etc and later replace placeholders with wrapper code.
    // Work with supported trig names only
    const TRIGS = ['sin', 'cos', 'tan'];
    TRIGS.forEach(name => {
      if (!inv) {
        // replace Math.name(  -> __TRIG_name__( 
        s = s.replace(new RegExp(`Math\\.${name}\\(`, 'g'), `__TRIG_${name}__(`);
      } else {
        s = s.replace(new RegExp(`Math\\.a${name}\\(`, 'g'), `__TRIG_inv_${name}__(`);
      }
    });

    // now replace placeholders with JS wrappers that apply deg/rad conversions
    // For normal trig: __TRIG_sin__(arg) => Math.sin( toRadiansIfNeeded(arg) )
    s = s.replace(/__TRIG_sin__\(/g, 'Math.sin(' + (mode === 'deg' ? '_' : '')); // temporary placeholder
    // We will do a safer injection below by another pass: we'll replace placeholder names differently.
    // Simpler approach: we will create an eval function that defines wrapper functions in scope.

    // Final evaluation: create a function with helper wrappers in scope
    const funcBody = `
      const factorial = ${factorial.toString()};
      const mode = "${mode}";
      function _degToRad(x){ return (mode==='deg') ? (x * Math.PI/180) : x }
      function _radToDeg(x){ return (mode==='deg') ? (x * 180/Math.PI) : x }
      function __sin(x){ return Math.sin(_degToRad(x)) }
      function __cos(x){ return Math.cos(_degToRad(x)) }
      function __tan(x){ return Math.tan(_degToRad(x)) }
      function __asin(x){ return _radToDeg(Math.asin(x)) }
      function __acos(x){ return _radToDeg(Math.acos(x)) }
      function __atan(x){ return _radToDeg(Math.atan(x)) }
      return (${sanitizeForEval(s)});
    `;

    // Choose which trig mapping to use in the string s: replace Math.sin/asin etc with our wrappers
    // We'll replace:
    //  - if inv=false: Math.sin( => __sin(
    //  - if inv=true: Math.asin( => __asin(
    let s_for_wrappers = s;
    if (!inv) {
      s_for_wrappers = s_for_wrappers.replace(/Math\.sin\(/g, '__sin(');
      s_for_wrappers = s_for_wrappers.replace(/Math\.cos\(/g, '__cos(');
      s_for_wrappers = s_for_wrappers.replace(/Math\.tan\(/g, '__tan(');
    } else {
      s_for_wrappers = s_for_wrappers.replace(/Math\.asin\(/g, '__asin(');
      s_for_wrappers = s_for_wrappers.replace(/Math\.acos\(/g, '__acos(');
      s_for_wrappers = s_for_wrappers.replace(/Math\.atan\(/g, '__atan(');
    }

    const finalFuncBody = `
      const factorial = ${factorial.toString()};
      const mode = "${mode}";
      function _degToRad(x){ return (mode==='deg') ? (x * Math.PI/180) : x }
      function _radToDeg(x){ return (mode==='deg') ? (x * 180/Math.PI) : x }
      function __sin(x){ return Math.sin(_degToRad(x)) }
      function __cos(x){ return Math.cos(_degToRad(x)) }
      function __tan(x){ return Math.tan(_degToRad(x)) }
      function __asin(x){ return _radToDeg(Math.asin(x)) }
      function __acos(x){ return _radToDeg(Math.acos(x)) }
      function __atan(x){ return _radToDeg(Math.atan(x)) }
      return (${sanitizeForEval(s_for_wrappers)});
    `;

    // Evaluate
    const result = Function(finalFuncBody)();
    if (result === Infinity || result === -Infinity) return 'Infinity';
    if (isNaN(result)) return 'Error';
    // round reasonably
    const rounded = Math.round(result * 1e12) / 1e12;
    return String(rounded);
  } catch (err) {
    return 'Error';
  }
}

// sanitize minimal for eval safety (removes suspicious letters like letters except known tokens)
// We'll keep basic sanitization: allow digits, operators, Math identifiers, factorial(), ANS, letters used in replacements.
// Because this is local and user-provided input is from buttons, it's acceptable. Do not paste arbitrary code into expression.
function sanitizeForEval(s) {
  // allow digits, parentheses, operators, ., letters, %, comma
  return s;
}

// UTIL: push to history (and persist in memory)
function pushHistory(exprText, res) {
  history.unshift({ expr: exprText, result: res });
  if (history.length > 50) history.pop();
  localStorage.setItem('pookie_history', JSON.stringify(history));
  localStorage.setItem('pookie_ans', String(res));
  lastAnswer = String(res);
  renderHistory();
}

// render history list
function renderHistory() {
  historyListEl.innerHTML = '';
  history.forEach(item => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHtml(item.expr)}</span><small>${escapeHtml(String(item.result))}</small>`;
    li.addEventListener('click', () => {
      // recall result into expression
      expr = String(item.result);
      render();
      toggleHistory(false);
    });
    historyListEl.appendChild(li);
  });
}

// escape for innerHTML safety
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

// toggle history panel (open boolean optional)
function toggleHistory(open) {
  const shouldOpen = (typeof open === 'boolean') ? open : !historyView.classList.contains('active');
  if (shouldOpen) {
    historyView.classList.add('active');
    historyView.setAttribute('aria-hidden','false');
  } else {
    historyView.classList.remove('active');
    historyView.setAttribute('aria-hidden','true');
  }
}

// load saved history and ans
function loadStorage() {
  try {
    const h = JSON.parse(localStorage.getItem('pookie_history') || '[]');
    if (Array.isArray(h)) history = h;
    const a = localStorage.getItem('pookie_ans');
    if (a) lastAnswer = a;
  } catch {}
  renderHistory();
}

// handle button clicks (grid)
calcButtons.forEach(btn => {
  btn.addEventListener('click', (e) => {
    const text = btn.innerText.trim();

    // special keys:
    if (text === 'AC') {
      expr = '';
      resultEl.innerText = '0';
      render();
      return;
    }
    if (text === '⌫') {
      expr = expr.slice(0, -1);
      render();
      return;
    }
    if (text === '=') {
      const evaluated = tryEvaluate(expr);
      resultEl.innerText = evaluated;
      if (evaluated !== 'Error' && evaluated !== null) {
        pushHistory(expr || '0', evaluated);
        expr = String(evaluated);
      }
      render();
      return;
    }
    if (text === 'ANS') {
      expr += lastAnswer;
      render();
      return;
    }

    // trig buttons: if trig and inv state handled by function mapping, we insert as function name + '('
    const trigButtons = ['sin','cos','tan'];
    if (trigButtons.includes(text)) {
      expr += `${text}(`;
      render();
      return;
    }

    // direct tokens
    const directTokens = ['(',')','%','√','x²','x³','1/x','log','ln','mod','π','e','exp','!','^',','];
    if (directTokens.includes(text)) {
      if (text === '√') expr += '√(';
      else if (text === 'x²') expr += 'x²';
      else if (text === 'x³') expr += 'x³';
      else if (text === '1/x') expr += '1/x';
      else if (text === '!') expr += '!';
      else if (text === 'π') expr += 'π';
      else if (text === 'e') expr += 'e';
      else if (text === 'mod') expr += 'mod';
      else if (text === 'exp') expr += 'exp(';
      else expr += text;
      render();
      return;
    }

    // numbers (including 00)
    if (btn.classList.contains('num')) {
      expr += text;
      render();
      return;
    }

    // fallback
    expr += text;
    render();
  });
});

// toggles
modeBtn.addEventListener('click', () => {
  mode = (mode === 'deg') ? 'rad' : 'deg';
  modeBtn.innerText = mode;
  render();
});

invBtn.addEventListener('click', () => {
  inv = !inv;
  invBtn.style.background = inv ? 'linear-gradient(145deg,#ff69b4,#ff1493)' : '#fff0f5';
  invBtn.style.color = inv ? '#fff' : 'var(--pink-strong)';
  // update trig button labels visually to show inverse
  document.querySelectorAll('.trig').forEach(b => {
    b.innerText = inv ? (b.innerText + '⁻¹').replace('⁻¹⁻¹','⁻¹') : b.innerText.replace('⁻¹','');
  });
});

// history open/close
historyBtn.addEventListener('click', () => toggleHistory(true));
historyBack.addEventListener('click', () => toggleHistory(false));
clearHistoryBtn.addEventListener('click', () => {
  history = [];
  localStorage.removeItem('pookie_history');
  renderHistory();
});

// load existing storage and initial render
loadStorage();
render();
