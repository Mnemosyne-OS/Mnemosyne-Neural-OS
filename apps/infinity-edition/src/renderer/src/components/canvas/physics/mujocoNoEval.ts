// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mujocoNoEval — makes MuJoCo's JavaScript glue run under this renderer's CSP.
 *
 * 🚨 Measured in Chromium with the app's own policy (`script-src 'self'
 * 'unsafe-inline' 'wasm-unsafe-eval'`): the .wasm loads, then the glue throws
 * `EvalError` before the engine exists. Emscripten's Embind builds each
 * binding's invoker as a string and compiles it with `new Function` (a speed
 * trick). Emscripten has a no-eval build (`-sDYNAMIC_EXECUTION=0`); the
 * official `@mujoco/mujoco` package is not built that way.
 *
 * ⛔ Adding 'unsafe-eval' to the renderer's CSP would open eval to every
 * script of the app for the sake of one experimental layer. Instead the two
 * `new Function` sites are replaced, at build time, by closures that do what
 * the generated code does, line for line (the generated templates are in the
 * package's mujoco.js: `createJsInvoker` and `__emval_get_method_caller`).
 *
 * 🚨 The patch THROWS when it does not find exactly the code it expects, the
 * same rule as `rewriteLibp2pWsNamespaceImport` in vite.config.ts: a package
 * update that changes the glue must stop the build, never ship an unpatched
 * file that dies on the first frame.
 *
 * @module components/canvas/physics/mujocoNoEval
 */

const INVOKER_EVAL = 'var invokerFn = new Function(...args, invokerFnBody)(...closureArgs);';
const INVOKER_SAFE =
  'var invokerFn = __mnemoInvoker(argTypes, isClassMethodFunc, returns, needsDestructorStack, '
  + 'humanName, throwBindingError, cppInvokerFunc, cppTargetFunc, runDestructors, checkArgCount, minArgs, expectedArgCount);';

const CALLER_EVAL = 'var invokerFunction = new Function(...params, functionBody)(...args);';
const CALLER_SAFE = 'var invokerFunction = __mnemoMethodCaller(kind, types, retType, emval_returnValue);';

/** The two closures, prepended to the glue. Each mirrors its template. */
const HELPERS = `
/* mnemo: no-eval replacements for Embind's generated invokers (mujocoNoEval.ts). */
function __mnemoInvoker(argTypes, isClassMethodFunc, returns, needsDestructorStack, humanName, throwBindingError, invoker, fn, runDestructors, checkArgCount, minArgs, maxArgs) {
  var argCount = argTypes.length - 2;
  var retType = argTypes[0];
  var classParam = argTypes[1];
  return function () {
    checkArgCount(arguments.length, minArgs, maxArgs, humanName, throwBindingError);
    var destructors = needsDestructorStack ? [] : null;
    var wired = [fn];
    var thisWired;
    if (isClassMethodFunc) { thisWired = classParam['toWireType'](destructors, this); wired.push(thisWired); }
    var argsWired = new Array(argCount);
    for (var i = 0; i < argCount; ++i) {
      argsWired[i] = argTypes[i + 2]['toWireType'](destructors, arguments[i]);
      wired.push(argsWired[i]);
    }
    var rv = invoker.apply(null, wired);
    if (needsDestructorStack) {
      runDestructors(destructors);
    } else {
      for (var j = isClassMethodFunc ? 1 : 2; j < argTypes.length; ++j) {
        if (argTypes[j].destructorFunction !== null) argTypes[j].destructorFunction(j === 1 ? thisWired : argsWired[j - 2]);
      }
    }
    if (returns) return retType['fromWireType'](rv);
  };
}
function __mnemoMethodCaller(kind, types, retType, emval_returnValue) {
  return function (obj, func, destructorsRef, args) {
    var list = kind === 0 ? [obj] : [];
    var offset = 0;
    for (var i = 0; i < types.length; ++i) {
      list.push(types[i].readValueFromPointer(args + offset));
      offset += types[i].argPackAdvance;
    }
    var rv = kind === 1 ? new (Function.prototype.bind.apply(func, [null].concat(list)))() : func.call.apply(func, list);
    if (!retType.isVoid) return emval_returnValue(retType, destructorsRef, rv);
  };
}
`;

/** True when this module id is MuJoCo's glue (either build). */
export function isMujocoGlue(id: string): boolean {
  return /[\\/]@mujoco[\\/]mujoco[\\/](mt[\\/])?mujoco\.js(\?|$)/.test(id);
}

function replaceOnce(code: string, from: string, to: string): string {
  const at = code.indexOf(from);
  if (at < 0 || code.indexOf(from, at + from.length) >= 0) {
    throw new Error(`[mujoco-no-eval] expected exactly one "${from.slice(0, 48)}…" in @mujoco/mujoco — the Embind glue changed shape; re-check mujocoNoEval.ts before shipping`);
  }
  return code.slice(0, at) + to + code.slice(at + from.length);
}

/**
 * The glue with both `new Function` sites replaced. Throws when either site
 * is missing or doubled, or when any `new Function` survives.
 */
export function patchMujocoGlue(code: string): string {
  let out = replaceOnce(code, INVOKER_EVAL, INVOKER_SAFE);
  out = replaceOnce(out, CALLER_EVAL, CALLER_SAFE);
  if (out.includes('new Function')) {
    throw new Error('[mujoco-no-eval] a "new Function" is left in @mujoco/mujoco after the patch — the renderer CSP will refuse it');
  }
  return HELPERS + out;
}
