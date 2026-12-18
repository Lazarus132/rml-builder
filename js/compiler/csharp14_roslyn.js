(() => {
  "use strict";

  const ASSEMBLY = "RmlCSharp14ParserWasm";
  const LANGUAGE_VERSION = "14.0";
  const channels = {
    validator: {
      label: window.RMLI18n.t("ui.literal.a7ab40df6ec8"),
      url: new URL(
        "../workers/validator_worker.js?v=5-editor-live-worker-v786",
        document.currentScript?.src || window.location.href
      ).href,
      name: "rml-csharp14-validator",
      worker: null,
      failure: null
    },
    liveValidator: {
      label: window.RMLI18n.t("ui.literal.234a4dea5cec"),
      url: new URL(
        "../workers/validator_worker.js?v=5-editor-live-worker-v786",
        document.currentScript?.src || window.location.href
      ).href,
      name: "rml-csharp14-live-validator",
      worker: null,
      failure: null
    },
    compiler: {
      label: window.RMLI18n.t("ui.literal.141c18e0da13"),
      url: new URL(
        "../workers/compiler_worker.js?v=6-reference-transaction&compiler-target=11-r2",
        document.currentScript?.src || window.location.href
      ).href,
      name: "rml-csharp14-compiler",
      worker: null,
      failure: null
    }
  };

  let requestSequence = 0;
  let syntaxKindsPromise = null;
  const pending = new Map();

  function describeError(error, fallback) {
    const message = error instanceof Error
      ? error.message
      : String(error || "");
    return message || fallback;
  }

  function rejectPending(channel, error) {
    for (const [id, request] of pending) {
      if (request.channel !== channel) continue;
      request.reject(error);
      pending.delete(id);
    }
  }

  function markWorkerFailed(channel, message) {
    if (channel.failure) return channel.failure;
    channel.failure = new Error(
      message ||
      `The isolated ${channel.label} worker stopped unexpectedly. Reload the Builder before trying again.`
    );
    const failedWorker = channel.worker;
    channel.worker = null;
    try {
      failedWorker?.terminate();
    } catch {}
    rejectPending(channel, channel.failure);
    return channel.failure;
  }

  function channelHasPendingRequests(
    channel
  ) {
    for (const request of pending.values()) {
      if (request.channel === channel) {
        return true;
      }
    }
    return false;
  }

  function releaseIdleChannel(channel) {
    if (
      !channel.worker ||
      channelHasPendingRequests(channel)
    ) {
      return false;
    }
    const worker = channel.worker;
    channel.worker = null;
    try {
      worker.terminate();
    } catch {}
    return true;
  }

  function scheduleIdleChannelRelease(
    channel
  ) {
    releaseIdleChannel(channel);
  }

  function releaseIdleWorkers() {
    let released = 0;
    let busy = 0;
    for (const channel of
      Object.values(channels)) {
      if (channelHasPendingRequests(channel)) {
        busy += 1;
      } else if (releaseIdleChannel(channel)) {
        released += 1;
      }
    }
    return Object.freeze({ released, busy });
  }

  function cancelCompilerOperations(
    reason = "The compiler operation was cancelled."
  ) {
    const channel = channels.compiler;
    const active = Boolean(
      channel.worker ||
      channelHasPendingRequests(channel)
    );
    if (!active) {
      return false;
    }
    const worker = channel.worker;
    channel.worker = null;
    try {
      worker?.terminate();
    } catch {}
    const error = new Error(
      reason instanceof Error
        ? reason.message
        : String(
            reason ||
            "The compiler operation was cancelled."
          )
    );
    error.code = "RML_COMPILER_CANCELLED";
    rejectPending(channel, error);
    return true;
  }

  function handleMessage(channel, event) {
    const message = event?.data;
    const request = pending.get(message?.id);
    if (!request || request.channel !== channel) return;

    if (message.type === "progress") {
      try {
        request.onProgress?.(message.progress);
      } catch (error) {
        console.error("Compiler progress callback failed.", error);
      }
      return;
    }

    pending.delete(message.id);
    scheduleIdleChannelRelease(channel);
    if (message.type === "result") {
      request.resolve(message.result);
      return;
    }

    const detail = String(
      message?.error?.message ||
      "The isolated compiler operation failed."
    );
    const error = new Error(detail);
    if (message?.error?.stack) {
      error.stack = String(message.error.stack);
    }
    request.reject(error);
  }

  function createWorker(channel) {
    if (channel.failure) throw channel.failure;
    if (channel.worker) return channel.worker;
    if (typeof globalThis.Worker !== "function") {
      throw markWorkerFailed(
        channel,
        "This browser does not support the isolated workers required for local C# validation and DLL builds."
      );
    }

    const nextWorker = new Worker(channel.url, {
      name: channel.name
    });
    channel.worker = nextWorker;
    nextWorker.addEventListener(
      "message",
      event => handleMessage(channel, event)
    );
    nextWorker.addEventListener("messageerror", () => {
      markWorkerFailed(
        channel,
        `The browser could not read a response from the isolated ${channel.label} worker. Reload the Builder before trying again.`
      );
    });
    nextWorker.addEventListener("error", event => {
      event.preventDefault?.();
      const detail = String(event?.message || "").trim();
      markWorkerFailed(
        channel,
        detail
          ? `The isolated ${channel.label} worker stopped: ${detail}`
          : `The isolated ${channel.label} worker stopped unexpectedly. Reload the Builder before trying again.`
      );
    });
    return channel.worker;
  }

  function invoke(
    channel,
    method,
    args = [],
    {
      onProgress = null
    } = {}
  ) {
    if (channel.failure) {
      return Promise.reject(channel.failure);
    }

    return new Promise((resolve, reject) => {
      let activeWorker;
      try {
        activeWorker = createWorker(channel);
      } catch (error) {
        reject(error);
        return;
      }

      const id = ++requestSequence;
      pending.set(id, {
        resolve,
        reject,
        onProgress,
        channel
      });

      try {
        activeWorker.postMessage({
          type: "invoke",
          id,
          method,
          args
        });
      } catch (error) {
        pending.delete(id);
        reject(markWorkerFailed(
          channel,
          `The ${channel.label} request could not be sent to its worker: ${describeError(error, "unknown browser error")}`
        ));
      }
    });
  }

  function ensureReady() {
    return invoke(
      channels.validator,
      "ensureReady",
      []
    );
  }

  function parse(source) {
    return invoke(
      channels.validator,
      "parse",
      [String(source ?? "")]
    );
  }

  function validate(source) {
    return invoke(
      channels.validator,
      "validate",
      [String(source ?? "")]
    );
  }

  function validateEditor(parameterKey, source) {
    return invoke(channels.liveValidator, "validateEditor", [
      String(parameterKey || ""), String(source ?? "")
    ]);
  }

  async function getSyntaxKinds() {
    if (!syntaxKindsPromise) {
      syntaxKindsPromise = invoke(
        channels.validator,
        "getSyntaxKinds"
      ).then(kinds => {
        if (
          !Array.isArray(kinds) ||
          kinds.length === 0 ||
          kinds.some(kind => typeof kind !== "string")
        ) {
          throw new TypeError("The Roslyn SyntaxKind catalog returned invalid names.");
        }
        return Object.freeze([...kinds]);
      }).catch(error => {
        syntaxKindsPromise = null;
        throw error;
      });
    }
    return [...await syntaxKindsPromise];
  }

  function configureReferences(
    files,
    identities,
    onProgress
  ) {
    return invoke(
      channels.compiler,
      "configureReferences",
      [
        Array.isArray(files) ? files : [],
        Array.isArray(identities)
          ? identities
          : []
      ],
      { onProgress }
    );
  }

  function compile(projects, options = {}) {
    const signal = options.signal || null;
    if (signal?.aborted) {
      return Promise.reject(
        signal.reason || Object.assign(
          new Error("The compiler operation was cancelled."),
          { code: "RML_COMPILER_CANCELLED" }
        )
      );
    }
    const workerOptions = {
      referenceFiles: Array.isArray(options.referenceFiles)
        ? options.referenceFiles
        : [],
      referenceIdentities:
        Array.isArray(options.referenceIdentities)
          ? options.referenceIdentities
          : [],
      emitPdb: options.emitPdb === true
    };
    const operation = invoke(
      channels.compiler,
      "compile",
      [Array.isArray(projects) ? projects : [], workerOptions],
      { onProgress: options.onProgress }
    );
    if (!signal) {
      return operation;
    }
    const cancelled = () => {
      cancelCompilerOperations(
        signal.reason ||
        "The compiler operation was cancelled."
      );
    };
    signal.addEventListener(
      "abort",
      cancelled,
      { once: true }
    );
    return operation.finally(() =>
      signal.removeEventListener(
        "abort",
        cancelled
      )
    );
  }

  function resetCompilerReferences() {
    if (
      !channels.compiler.worker ||
      channels.compiler.failure
    ) {
      return Promise.resolve();
    }
    return invoke(
      channels.compiler,
      "resetCompilerReferences"
    );
  }

  Object.defineProperty(
    window,
    "RMLCSharp14Roslyn",
    {
      value: Object.freeze({
        version: 13,
        name: "Roslyn C# 14 isolated browser compiler (.NET 9 host, .NET 11 target)",
        languageVersion: LANGUAGE_VERSION,
        assembly: ASSEMBLY,
        runtime: "split-dotnet9-browser-wasm-workers-net11-target",
        ensureReady,
        parse,
        validate,
        validateEditor,
        getSyntaxKinds,
        compile,
        configureReferences,
        resetCompilerReferences,
        cancelCompilerOperations,
        releaseIdleWorkers,
        capabilities: Object.freeze({
          syntaxValidation: true,
          binaryCompilation: true,
          portablePdb: false,
          offline: true,
          isolatedWorker: true,
          isolatedLiveDiagnostics: true,
          targetFramework: "net11.0"
        })
      }),
      configurable: true,
      enumerable: true
    }
  );
})();
