(() => {
  "use strict";

  const MODULE_ID = "1.24.40-scanner-v2-only";
  const VERSION = 1;
  const PROTOCOL = "rml-catalog-demand-v2";
  const PROTOCOL_VERSION = 2;
  const DATABASE_NAME = "rml-operator-recipes-v2";
  const DATABASE_VERSION = 1;
  const META_STORE = "meta";
  const SEARCH_STORE = "search-results";
  const ACTIVE_MANIFEST_KEY = "active-manifest";
  const MAX_RESOLVE_SELECTORS = 256;
  const MAX_RESOLVE_BODY_BYTES = 256 * 1024;
  const SAFE_RESOLVE_BODY_BYTES = 240 * 1024;
  const AUTHORITY_CONTRACT = Object.freeze({
    protocol: PROTOCOL,
    protocolVersion: 2,
    schemaVersion: 2,
    queryContractVersion: 2,
    indexContractVersion: 1,
    assemblyFingerprintVersion: 1,
    assemblyFingerprintAlgorithm:
      "sha256-canonical-json-assembly-name-version-fullname-sorted-mvid-v1",
    operatorRecipeIdentityVersion: 2,
    operatorRecipeIdentityAlgorithm:
      "rml-api-operator-id-positional-generic-template-stablehash64-v2",
    stableContractIdentityVersion: 3,
    stableContractIdentityAlgorithm:
      "rml-exact-api-semantic-positional-generic-template-v3",
    operatorRecipeFingerprintVersion: 1,
    operatorRecipeFingerprintAlgorithm:
      "sha256-sharded-length-prefixed-canonical-json-recipes-v1",
    indexFingerprintVersion: 1,
    indexFingerprintAlgorithm:
      "sha256-sharded-length-prefixed-canonical-json-recipe-index-v1",
    unsupportedApiCoverageContractVersion: 1,
    unsupportedApiFingerprintVersion: 1,
    unsupportedApiFingerprintAlgorithm:
      "sha256-sharded-length-prefixed-canonical-json-unsupported-api-v1",
    portableGraphTypeIdentityVersion: 1,
    portableGraphTypeIdentityAlgorithm:
      "rml-canonical-csharp-type-to-portable-graph-type-id-v1",
    closedGenericSpecializationVersion: 1,
    closedGenericSpecializationAlgorithm:
      "validate-constraints-substitute-template-then-portable-graph-type-id-v1",
    semanticReconcileContractVersion: 1,
    semanticReconcileAlgorithm:
      "rml-declared-api-exact-semantic-ancestry-substitution-v1"
  });
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder("utf-8", { fatal: true });

  if (
    window.RMLOperatorRecipeCatalogV2?.version >= VERSION &&
    window.RMLOperatorRecipeCatalogV2?.moduleId === MODULE_ID
  ) {
    return;
  }

  let databasePromise = null;
  let manifest = null;
  let session = null;
  let synchronizationPromise = null;
  const recipes = new Map();
  const typeContracts = new Map();
  const typeReferences = new Map();
  const semanticResolutions = new Map();
  const searchMemory = new Map();

  function clone(value) {
    return value == null ? value : structuredClone(value);
  }

  function nonEmptyString(value, label) {
    const text = String(value || "").trim();
    if (!text) {
      throw new Error(`Scanner recipe ${label} is missing.`);
    }
    return text;
  }

  function authorityToken(value = manifest) {
    return String(value?.authority?.authorityToken || "").trim();
  }

  function recipeFingerprint(value = manifest) {
    return String(
      value?.authority?.operatorRecipeFingerprint || ""
    ).trim();
  }

  function assemblyFingerprint(value = manifest) {
    return String(
      value?.authority?.assemblyFingerprint || ""
    ).trim();
  }

  function engineVersion(value = manifest) {
    return String(
      value?.authority?.engineVersion ||
      value?.engineVersion ||
      value?.health?.engineVersion ||
      "unknown"
    );
  }

  function validateAuthority(authority) {
    if (!authority || typeof authority !== "object") {
      throw new Error("The scanner recipe authority is missing.");
    }
    const required = [
      "authorityToken",
      "protocol",
      "protocolVersion",
      "schemaVersion",
      "queryContractVersion",
      "indexContractVersion",
      "assemblyFingerprintVersion",
      "assemblyFingerprintAlgorithm",
      "assemblyFingerprint",
      "operatorRecipeIdentityVersion",
      "operatorRecipeIdentityAlgorithm",
      "stableContractIdentityVersion",
      "stableContractIdentityAlgorithm",
      "operatorRecipeFingerprintVersion",
      "operatorRecipeFingerprintAlgorithm",
      "operatorRecipeFingerprint",
      "indexFingerprintVersion",
      "indexFingerprintAlgorithm",
      "indexFingerprint",
      "unsupportedApiCoverageContractVersion",
      "unsupportedApiFingerprintVersion",
      "unsupportedApiFingerprintAlgorithm",
      "unsupportedApiFingerprint",
      "portableGraphTypeIdentityVersion",
      "portableGraphTypeIdentityAlgorithm",
      "closedGenericSpecializationVersion",
      "closedGenericSpecializationAlgorithm",
      "semanticReconcileContractVersion",
      "semanticReconcileAlgorithm"
    ];
    for (const key of required) {
      if (
        authority[key] === undefined ||
        authority[key] === null ||
        String(authority[key]).trim() === ""
      ) {
        throw new Error(
          `The scanner recipe authority field '${key}' is missing.`
        );
      }
    }
    if (
      String(authority.protocol) !== PROTOCOL ||
      Number(authority.protocolVersion) !== PROTOCOL_VERSION
    ) {
      throw new Error(
        `Unsupported scanner recipe protocol '${String(authority.protocol)}' v${Number(authority.protocolVersion) || 0}.`
      );
    }
    for (const [key, expected] of Object.entries(AUTHORITY_CONTRACT)) {
      const actual = typeof expected === "number"
        ? Number(authority[key])
        : String(authority[key] || "");
      if (actual !== expected) {
        throw new Error(
          `Unsupported scanner recipe authority field '${key}': '${actual}'.`
        );
      }
    }
    return authority;
  }

  function validateManifest(value) {
    if (
      !value ||
      typeof value !== "object" ||
      value.record !== "manifest"
    ) {
      throw new Error("The scanner recipe manifest is invalid.");
    }
    validateAuthority(value.authority);
    if (
      value.declaredMembersOnly !== true ||
      value.fullCatalogTransferSupported !== false ||
      value.indexDownloadRequired !== false ||
      value.paletteTransport !== "server-search" ||
      value.recipeTransport !== "on-demand-resolve"
    ) {
      throw new Error(
        "The scanner recipe manifest does not expose the required declared-only on-demand contract."
      );
    }
    if (
      !value.endpoints ||
      typeof value.endpoints !== "object" ||
      !String(value.endpoints.search || "").trim() ||
      !String(value.endpoints.resolve || "").trim()
    ) {
      throw new Error("The scanner recipe endpoints are missing.");
    }
    return value;
  }

  function openDatabase() {
    if (databasePromise) return databasePromise;
    if (typeof indexedDB === "undefined") {
      databasePromise = Promise.resolve(null);
      return databasePromise;
    }
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(
        DATABASE_NAME,
        DATABASE_VERSION
      );
      request.onupgradeneeded = () => {
        const database = request.result;
        for (const name of [
          META_STORE,
          SEARCH_STORE
        ]) {
          if (!database.objectStoreNames.contains(name)) {
            database.createObjectStore(name);
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(
        request.error || new Error("The scanner recipe cache could not be opened.")
      );
      request.onblocked = () => reject(
        new Error("The scanner recipe cache upgrade is blocked.")
      );
    }).catch(error => {
      console.warn("[RML recipe v2] IndexedDB is unavailable.", error);
      return null;
    });
    return databasePromise;
  }

  async function idbGet(storeName, key) {
    const database = await openDatabase();
    if (!database) return undefined;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function idbGetMany(storeName, keys) {
    const database = await openDatabase();
    if (!database || keys.length === 0) return [];
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const store = transaction.objectStore(storeName);
      const values = new Array(keys.length);
      let remaining = keys.length;
      keys.forEach((key, index) => {
        const request = store.get(key);
        request.onsuccess = () => {
          values[index] = request.result;
          remaining -= 1;
          if (remaining === 0) resolve(values);
        };
        request.onerror = () => reject(request.error);
      });
      transaction.onerror = () => reject(transaction.error);
    });
  }

  async function idbPut(storeName, key, value) {
    const database = await openDatabase();
    if (!database) return false;
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(value, key);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(
        transaction.error || new Error("The scanner recipe cache write was aborted.")
      );
    });
  }

  function authorityCacheKey(token, identity) {
    return `${String(token || "")}\u0000${String(identity || "")}`;
  }

  function canonicalValue(value) {
    if (Array.isArray(value)) {
      return value.map(item =>
        item === undefined || typeof item === "function" || typeof item === "symbol"
          ? null
          : canonicalValue(item)
      );
    }
    if (value && typeof value === "object") {
      const result = {};
      for (const key of Object.keys(value).sort()) {
        const item = value[key];
        if (
          item === undefined ||
          item === null ||
          typeof item === "function" ||
          typeof item === "symbol"
        ) {
          continue;
        }
        result[key] = canonicalValue(item);
      }
      return result;
    }
    return value;
  }

  function canonicalStringify(value) {
    return JSON.stringify(canonicalValue(value));
  }

  // System.Text.Json's default JavaScriptEncoder emits a deterministic,
  // HTML-safe ASCII representation. Recipe-v2 digests are produced by the
  // scanner over exactly those bytes, so the browser must use the same wire
  // representation instead of JSON.stringify's less restrictive escaping.
  function scannerCanonicalJsonString(value) {
    let output = '"';
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      if (code === 0x5c) output += "\\\\";
      else if (code === 0x08) output += "\\b";
      else if (code === 0x09) output += "\\t";
      else if (code === 0x0a) output += "\\n";
      else if (code === 0x0c) output += "\\f";
      else if (code === 0x0d) output += "\\r";
      else if (
        code < 0x20 || code > 0x7e || code === 0x22 || code === 0x26 ||
        code === 0x27 || code === 0x2b || code === 0x3c || code === 0x3e ||
        code === 0x60
      ) {
        output += `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
      } else {
        output += value[index];
      }
    }
    return `${output}"`;
  }

  function scannerCanonicalStringify(value) {
    const canonical = canonicalValue(value);
    if (canonical === null) return "null";
    if (typeof canonical === "string") return scannerCanonicalJsonString(canonical);
    if (typeof canonical === "number" || typeof canonical === "boolean") {
      return JSON.stringify(canonical);
    }
    if (Array.isArray(canonical)) {
      return `[${canonical.map(scannerCanonicalStringify).join(",")}]`;
    }
    return `{${Object.keys(canonical).map(key =>
      `${scannerCanonicalJsonString(key)}:${scannerCanonicalStringify(canonical[key])}`
    ).join(",")}}`;
  }

  function asciiJsonStringify(value) {
    return JSON.stringify(value).replace(
      /[^\x20-\x7e]/g,
      character => {
        const code = character.charCodeAt(0);
        return `\\u${code.toString(16).padStart(4, "0")}`;
      }
    );
  }

  async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)]
      .map(value => value.toString(16).padStart(2, "0"))
      .join("");
  }

  async function sha256Text(value) {
    return sha256Hex(textEncoder.encode(String(value)));
  }

  function sortedBindingRows(value) {
    const source = value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
    return Object.keys(source)
      .sort()
      .map(key => ({ key, value: String(source[key] ?? "") }));
  }

  async function semanticContractDigest(selector) {
    const contract = selector?.contract;
    const parameterRow = (value, index) => ({
      position: Math.max(0, Number(value?.position) || index),
      name: String(value?.name || ""),
      type: String(value?.type || value?.elementType || ""),
      typeTemplate: String(value?.typeTemplate || value?.elementTypeTemplate || ""),
      isByRef: value?.isByRef === true,
      isIn: value?.isIn === true,
      isOut: value?.isOut === true,
      isOptional: value?.isOptional === true,
      hasDefaultValue: value?.hasDefaultValue === true,
      defaultValueCSharp: value?.defaultValueCSharp ?? null
    });
    const genericRow = (value, index) => ({
      name: String(value?.name || ""),
      position: Math.max(0, Number(value?.position) || index),
      referenceTypeConstraint: value?.referenceTypeConstraint === true,
      valueTypeConstraint: value?.valueTypeConstraint === true,
      defaultConstructorConstraint: value?.defaultConstructorConstraint === true,
      unmanagedConstraint: value?.unmanagedConstraint === true,
      notNullConstraint: value?.notNullConstraint === true,
      allowsRefStructConstraint: value?.allowsRefStructConstraint === true,
      variance: String(value?.variance || ""),
      constraints: (Array.isArray(value?.constraints) ? value.constraints : [])
        .map(item => String(item || "")),
      constraintTemplates: (Array.isArray(value?.constraintTemplates)
        ? value.constraintTemplates
        : []).map(item => String(item || ""))
    });
    const portRow = value => ({
      id: String(value?.id || ""),
      type: String(value?.type || ""),
      csType: String(value?.csType || ""),
      csTypeTemplate: String(value?.csTypeTemplate || ""),
      typeVar: String(value?.typeVar || ""),
      generic: value?.generic === true,
      optional: value?.optional === true,
      role: String(value?.role || ""),
      valueKind: String(value?.valueKind || "")
    });
    const enumRow = value => ({
      name: String(value?.name || ""),
      value: String(value?.value ?? value?.numericValue ?? "")
    });
    const canonical = {
      contract: contract && typeof contract === "object"
        ? {
            schemaVersion: Number(contract.schemaVersion) || 0,
            kind: String(contract.kind || ""),
            ownerType: String(contract.ownerType || ""),
            ownerTypeTemplate: String(contract.ownerTypeTemplate || ""),
            memberName: String(contract.memberName || ""),
            parameters: (Array.isArray(contract.parameters) ? contract.parameters : [])
              .map(parameterRow)
              .slice()
              .sort((left, right) =>
                (Number(left?.position) || 0) - (Number(right?.position) || 0)
              ),
            returnType: String(contract.returnType || ""),
            returnTypeTemplate: String(contract.returnTypeTemplate || ""),
            isStatic: contract.isStatic === true,
            genericArity: Math.max(0, Number(contract.genericArity) || 0),
            hookVisibility: String(contract.hookVisibility || ""),
            invocationKind: String(contract.invocationKind || ""),
            isSpecialName: contract.isSpecialName == null
              ? null
              : contract.isSpecialName === true,
            isOperator: contract.isOperator == null
              ? null
              : contract.isOperator === true,
            isConversionOperator: contract.isConversionOperator == null
              ? null
              : contract.isConversionOperator === true,
            operatorToken: contract.operatorToken ?? null,
            conversionKind: contract.conversionKind ?? null,
            isCheckedOperator: contract.isCheckedOperator == null
              ? null
              : contract.isCheckedOperator === true,
            ownerGenericParameters: (Array.isArray(contract.ownerGenericParameters)
              ? contract.ownerGenericParameters
              : []).map(genericRow).slice().sort((left, right) =>
                (Number(left?.position) || 0) - (Number(right?.position) || 0)
              ),
            methodGenericParameters: (Array.isArray(contract.methodGenericParameters)
              ? contract.methodGenericParameters
              : []).map(genericRow).slice().sort((left, right) =>
                (Number(left?.position) || 0) - (Number(right?.position) || 0)
              ),
            inputPorts: (Array.isArray(contract.inputPorts) ? contract.inputPorts : [])
              .map(portRow),
            outputPorts: (Array.isArray(contract.outputPorts) ? contract.outputPorts : [])
              .map(portRow),
            enumUnderlyingType: String(contract.enumUnderlyingType || ""),
            enumIsFlags: contract.enumIsFlags === true,
            enumValues: (Array.isArray(contract.enumValues) ? contract.enumValues : [])
              .map(enumRow)
              .slice()
              .sort((left, right) =>
                String(left?.name || "").localeCompare(String(right?.name || "")) ||
                String(left?.value || "").localeCompare(String(right?.value || ""))
              ),
            enumValue: String(contract.enumValue || ""),
            enumDefaultValue: String(contract.enumDefaultValue || ""),
            genericBindings: sortedBindingRows(contract.genericBindings)
          }
        : null,
      selectorGenericBindings: sortedBindingRows(selector?.genericBindings)
    };
    return sha256Text(scannerCanonicalStringify(canonical));
  }

  async function resolveRequestDigest(request) {
    const semanticRows = [];
    for (const selector of request.semanticContracts || []) {
      semanticRows.push({
        selectorId: String(selector.selectorId || ""),
        contractDigest: await semanticContractDigest(selector)
      });
    }
    semanticRows.sort((left, right) =>
      left.selectorId.localeCompare(right.selectorId)
    );
    return sha256Text(scannerCanonicalStringify({
      currentAuthority: String(request.authorityToken || ""),
      operatorIds: [...new Set(request.operatorIds || [])].sort(),
      stableContractIds: [...new Set(request.stableContractIds || [])].sort(),
      csTypes: [...new Set(request.csTypes || [])].sort(),
      semanticContracts: semanticRows
    }));
  }

  async function framedFingerprint(lines) {
    let total = 0;
    const encoded = lines.map(line => {
      const bytes = textEncoder.encode(line);
      total += 8 + bytes.byteLength;
      return bytes;
    });
    const framed = new Uint8Array(total);
    let offset = 0;
    for (const bytes of encoded) {
      let length = BigInt(bytes.byteLength);
      for (let index = 7; index >= 0; index -= 1) {
        framed[offset + index] = Number(length & 0xffn);
        length >>= 8n;
      }
      offset += 8;
      framed.set(bytes, offset);
      offset += bytes.byteLength;
    }
    return sha256Hex(framed);
  }

  function normalizeResolveRequest(source) {
    const strings = key => [...new Set(
      (Array.isArray(source?.[key]) ? source[key] : [])
        .map(value => String(value || "").trim())
        .filter(Boolean)
    )].sort();
    const semanticContracts = [];
    const selectorIds = new Set();
    for (const selector of Array.isArray(source?.semanticContracts)
      ? source.semanticContracts
      : []) {
      const selectorId = String(selector?.selectorId || "").trim();
      if (
        !selectorId ||
        !selector?.contract ||
        typeof selector.contract !== "object"
      ) {
        throw new Error("Scanner recipe resolve contains an invalid semantic selector.");
      }
      if (selectorIds.has(selectorId)) {
        throw new Error(
          `Scanner recipe semantic selector '${selectorId}' occurs more than once.`
        );
      }
      selectorIds.add(selectorId);
      semanticContracts.push({
        selectorId,
        contract: clone(selector.contract),
        genericBindings: clone(
          selector.genericBindings && typeof selector.genericBindings === "object"
            ? selector.genericBindings
            : {}
        )
      });
    }
    semanticContracts.sort((left, right) =>
      left.selectorId.localeCompare(right.selectorId)
    );
    return {
      authorityToken: String(source?.authorityToken || authorityToken()),
      operatorIds: strings("operatorIds"),
      stableContractIds: strings("stableContractIds"),
      csTypes: strings("csTypes"),
      semanticContracts
    };
  }

  function selectorCount(request) {
    return request.operatorIds.length +
      request.stableContractIds.length +
      request.csTypes.length +
      request.semanticContracts.length;
  }

  function splitResolveRequest(source, limits = {}) {
    const request = normalizeResolveRequest(source);
    const maximumSelectors = Math.min(
      MAX_RESOLVE_SELECTORS,
      Math.max(1, Number(limits.resolveSelectors) || MAX_RESOLVE_SELECTORS)
    );
    const maximumBytes = Math.min(
      SAFE_RESOLVE_BODY_BYTES,
      Math.max(1024, Number(limits.resolveBodyBytes) || MAX_RESOLVE_BODY_BYTES)
    );
    const selectors = [
      ...request.operatorIds.map(value => ({ kind: "operatorIds", value })),
      ...request.stableContractIds.map(value => ({ kind: "stableContractIds", value })),
      ...request.csTypes.map(value => ({ kind: "csTypes", value })),
      ...request.semanticContracts.map(value => ({ kind: "semanticContracts", value }))
    ];
    const batches = [];
    let current = normalizeResolveRequest({
      authorityToken: request.authorityToken
    });
    const pushCurrent = () => {
      if (selectorCount(current) > 0) batches.push(current);
      current = normalizeResolveRequest({ authorityToken: request.authorityToken });
    };
    for (const selector of selectors) {
      current[selector.kind].push(selector.value);
      const body = asciiJsonStringify(current);
      if (
        selectorCount(current) > maximumSelectors ||
        textEncoder.encode(body).byteLength > maximumBytes
      ) {
        current[selector.kind].pop();
        pushCurrent();
        current[selector.kind].push(selector.value);
        const isolated = asciiJsonStringify(current);
        if (textEncoder.encode(isolated).byteLength > maximumBytes) {
          throw new Error(
            `Scanner recipe selector '${selector.value?.selectorId || selector.value}' exceeds the resolve body limit.`
          );
        }
      }
    }
    pushCurrent();
    return batches;
  }

  function mergeStage(target, stage) {
    for (const [key, value] of stage.recipes) target.recipes.set(key, value);
    for (const [key, value] of stage.typeContracts) target.typeContracts.set(key, value);
    for (const [key, value] of stage.typeReferences) target.typeReferences.set(key, value);
    for (const [key, value] of stage.semanticResolutions) target.semanticResolutions.set(key, value);
    target.missing.push(...stage.missing);
    target.missingTypeContracts.push(...stage.missingTypeContracts);
  }

  async function parseResolveResponse(response, request) {
    const text = await response.text();
    const lines = text.split(/\n/).filter(line => line.length > 0);
    if (lines.length < 2) {
      throw new Error("The scanner recipe response ended before its commit.");
    }
    const records = lines.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(
          `The scanner recipe response contains invalid NDJSON at record ${index + 1}: ${error.message}`
        );
      }
    });
    const header = records[0];
    const commit = records.at(-1);
    if (header?.record !== "header" || commit?.record !== "commit") {
      throw new Error("The scanner recipe response header or commit is missing.");
    }
    validateAuthority(header.authority);
    if (
      String(header.protocol) !== PROTOCOL ||
      Number(header.protocolVersion) !== PROTOCOL_VERSION ||
      commit.complete !== true ||
      authorityToken(header) !== authorityToken() ||
      String(commit.authorityToken || "") !== authorityToken(header)
    ) {
      throw new Error("The scanner recipe response authority is inconsistent.");
    }
    const expectedRequestDigest = await resolveRequestDigest(request);
    if (
      String(header.requestDigest || "") !== expectedRequestDigest ||
      String(commit.requestDigest || "") !== expectedRequestDigest
    ) {
      throw new Error("The scanner recipe response request digest is invalid.");
    }
    const middleLines = lines.slice(1, -1);
    const fingerprint = await framedFingerprint(middleLines);
    if (
      String(commit.resolveFingerprintAlgorithm || "") !==
        String(header.resolveFingerprintAlgorithm || "") ||
      String(commit.resolveFingerprint || "") !== fingerprint
    ) {
      throw new Error("The scanner recipe response fingerprint is invalid.");
    }
    if (Number(commit.recordCount) !== records.length) {
      throw new Error("The scanner recipe response record count is invalid.");
    }
    const stage = {
      header,
      commit,
      recipes: new Map(),
      typeContracts: new Map(),
      typeReferences: new Map(),
      semanticResolutions: new Map(),
      missing: [],
      missingTypeContracts: []
    };
    const requestedSemanticDigests = new Map();
    for (const selector of request.semanticContracts || []) {
      requestedSemanticDigests.set(
        String(selector.selectorId || ""),
        await semanticContractDigest(selector)
      );
    }
    for (const record of records.slice(1, -1)) {
      if (record.record === "operator-recipe") {
        const recipe = record.recipe;
        const operatorId = nonEmptyString(recipe?.operatorId, "operator id");
        nonEmptyString(recipe?.stableContractId, "stable contract id");
        if (recipe?.declaredOnly !== true || Number(recipe?.recipeContractVersion) < 2) {
          throw new Error(`Scanner recipe '${operatorId}' is not a declared v2 recipe.`);
        }
        if (stage.recipes.has(operatorId)) {
          throw new Error(`Scanner recipe '${operatorId}' was returned more than once.`);
        }
        stage.recipes.set(operatorId, recipe);
      } else if (record.record === "type-contract") {
        const contract = record.contract;
        const key = nonEmptyString(
          contract?.csTypeTemplate || contract?.csType || record.operatorId,
          "type contract identity"
        );
        if (stage.typeContracts.has(key)) {
          throw new Error(`Scanner type contract '${key}' was returned more than once.`);
        }
        stage.typeContracts.set(key, record);
      } else if (record.record === "type-reference") {
        const reference = record.reference;
        const csType = nonEmptyString(reference?.csType, "type reference C# type");
        const key = nonEmptyString(
          reference?.csTypeTemplate || csType,
          "type reference identity"
        );
        nonEmptyString(
          reference?.portableGraphTypeId,
          `portable graph type identity for '${csType}'`
        );
        if (stage.typeReferences.has(key)) {
          throw new Error(`Scanner type reference '${key}' was returned more than once.`);
        }
        stage.typeReferences.set(key, reference);
      } else if (record.record === "semantic-resolution") {
        const resolution = record.resolution;
        const key = nonEmptyString(resolution?.selectorId, "semantic selector id");
        if (!requestedSemanticDigests.has(key)) {
          throw new Error(
            `Scanner returned an unrequested semantic selector '${key}'.`
          );
        }
        if (stage.semanticResolutions.has(key)) {
          throw new Error(`Scanner semantic selector '${key}' was returned more than once.`);
        }
        if (
          String(resolution?.contractDigest || "") !==
            requestedSemanticDigests.get(key)
        ) {
          throw new Error(
            `Scanner semantic selector '${key}' has the wrong contract digest.`
          );
        }
        const candidates = Array.isArray(resolution?.candidates)
          ? resolution.candidates
          : [];
        const status = String(resolution?.status || "");
        if (
          (status === "unique" && candidates.length !== 1) ||
          (status === "ambiguous" && candidates.length < 2) ||
          (status === "none" && candidates.length !== 0) ||
          !["unique", "ambiguous", "none"].includes(status)
        ) {
          throw new Error(
            `Scanner semantic selector '${key}' has an invalid status cardinality.`
          );
        }
        for (const candidate of candidates) {
          if (
            String(candidate?.proof?.authorityToken || "") !== authorityToken(header) ||
            !String(candidate?.proof?.proofHash || "").trim() ||
            !String(candidate?.operatorId || "").trim() ||
            !String(candidate?.stableContractId || "").trim()
          ) {
            throw new Error(`Scanner semantic proof '${key}' is incomplete.`);
          }
        }
        stage.semanticResolutions.set(key, resolution);
      } else if (record.record === "missing") {
        stage.missing.push(record);
      } else if (record.record === "missing-type-contract") {
        stage.missingTypeContracts.push(record);
      } else {
        throw new Error(`Unknown scanner recipe record '${String(record.record || "")}'.`);
      }
    }
    if (stage.semanticResolutions.size !== requestedSemanticDigests.size) {
      const missing = [...requestedSemanticDigests.keys()].find(
        key => !stage.semanticResolutions.has(key)
      );
      throw new Error(
        `Scanner omitted semantic selector '${String(missing || "<unknown>")}'.`
      );
    }
    for (const [selectorId, resolution] of stage.semanticResolutions) {
      if (resolution.status !== "unique") continue;
      const candidate = resolution.candidates[0];
      const recipe = stage.recipes.get(String(candidate.operatorId || ""));
      if (
        !recipe ||
        String(recipe.stableContractId || "") !==
          String(candidate.stableContractId || "")
      ) {
        throw new Error(
          `Scanner unique semantic selector '${selectorId}' has no matching recipe in the same verified response.`
        );
      }
    }
    const counts = {
      resolvedRecipeCount: stage.recipes.size,
      typeReferenceCount: stage.typeReferences.size,
      typeContractCount: stage.typeContracts.size,
      missingSelectorCount: stage.missing.length,
      missingTypeContractCount: stage.missingTypeContracts.length,
      semanticResolutionCount: stage.semanticResolutions.size,
      semanticUniqueCount: [...stage.semanticResolutions.values()]
        .filter(value => value.status === "unique").length,
      semanticAmbiguousCount: [...stage.semanticResolutions.values()]
        .filter(value => value.status === "ambiguous").length,
      semanticNoneCount: [...stage.semanticResolutions.values()]
        .filter(value => value.status === "none").length
    };
    for (const [key, value] of Object.entries(counts)) {
      if (Number(commit[key]) !== value) {
        throw new Error(`The scanner recipe response count '${key}' is invalid.`);
      }
    }
    return stage;
  }

  async function discoverSession() {
    const response = await fetch("/rml-scanner-status", {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`Scanner bridge status returned HTTP ${response.status}.`);
    }
    const value = await response.json();
    if (value?.available !== true || !Number.isInteger(Number(value.port))) {
      throw new Error("No ready scanner recipe authority is available.");
    }
    const port = Number(value.port);
    return {
      ...value,
      port,
      manifestProxyUrl: String(
        value.operatorRecipeDemandProxyUrl ||
        `/rml-scanner-demand-v2?resource=manifest&port=${port}`
      ),
      searchProxyUrl: String(
        value.operatorRecipeSearchProxyUrl ||
        `/rml-scanner-demand-v2?resource=search&port=${port}`
      ),
      resolveProxyUrl: String(
        value.operatorRecipeResolveProxyUrl ||
        `/rml-scanner-demand-v2?resource=resolve&port=${port}`
      )
    };
  }

  async function loadCachedManifest() {
    if (manifest) return manifest;
    const cached = await idbGet(META_STORE, ACTIVE_MANIFEST_KEY);
    if (!cached) return null;
    try {
      manifest = validateManifest(cached);
      return manifest;
    } catch (error) {
      console.warn("[RML recipe v2] Ignoring invalid cached manifest.", error);
      return null;
    }
  }

  async function synchronize({ allowCached = true } = {}) {
    if (synchronizationPromise) return synchronizationPromise;
    synchronizationPromise = (async () => {
      let nextSession;
      try {
        nextSession = await discoverSession();
        const response = await fetch(nextSession.manifestProxyUrl, {
          cache: "no-store",
          headers: { Accept: "application/json" }
        });
        if (!response.ok) {
          throw new Error(`Scanner recipe manifest returned HTTP ${response.status}.`);
        }
        const nextManifest = validateManifest(await response.json());
        const previousToken = authorityToken();
        const nextToken = authorityToken(nextManifest);
        // Persist the complete next authority before publishing any part of
        // it.  Until this await succeeds, all getters keep exposing the old
        // manifest together with its old hydrated closure.
        await idbPut(META_STORE, ACTIVE_MANIFEST_KEY, clone(nextManifest));
        // Publication below is deliberately synchronous: callers can observe
        // either old authority + old closure or new authority + empty closure,
        // never new authority + stale recipes/type contracts.
        if (previousToken !== nextToken) {
          recipes.clear();
          typeContracts.clear();
          typeReferences.clear();
          semanticResolutions.clear();
          searchMemory.clear();
        }
        manifest = nextManifest;
        session = nextSession;
        window.RMLScannerHealthSession = nextSession;
        if (!previousToken || previousToken !== nextToken) {
          window.dispatchEvent(new CustomEvent(
            "rml-operator-recipe-authority-ready",
            { detail: publicState() }
          ));
        }
        return nextManifest;
      } catch (error) {
        if (!allowCached) throw error;
        const cached = await loadCachedManifest();
        if (!cached) throw error;
        session = null;
        return cached;
      }
    })().finally(() => {
      synchronizationPromise = null;
    });
    return synchronizationPromise;
  }

  function searchDefinition(entry) {
    return {
      title: String(entry?.title || "API"),
      description: "",
      apiSearchText: String(entry?.searchText || ""),
      group: String(entry?.paletteGroup || "API"),
      symbol: String(entry?.symbol || "API"),
      expertOnly: entry?.expertOnly === true,
      hiddenFromPalette: entry?.hiddenFromPalette === true,
      catalogGenerated: true,
      scannerRecipeVerified: true,
      apiMemberKind: String(entry?.kind || ""),
      catalogType: String(entry?.declaringOwner || ""),
      catalogMember: String(entry?.memberName || ""),
      apiStableContractId: String(entry?.stableContractId || "")
    };
  }

  function searchCacheKey(parameters) {
    return authorityCacheKey(authorityToken(), canonicalStringify(parameters));
  }

  async function search(filters = {}) {
    await synchronize();
    const limit = Math.max(
      1,
      Math.min(
        Number(filters.limit) || 100,
        Number(manifest?.limits?.searchPageSize) || 100
      )
    );
    const parameters = {
      q: String(filters.q || "").trim(),
      kind: String(filters.kind || "").trim(),
      memberName: String(filters.memberName || "").trim(),
      memberDeclaringType: String(filters.memberDeclaringType || "").trim(),
      declaringOwner: String(filters.declaringOwner || "").trim(),
      cursor: String(filters.cursor || "").trim(),
      limit
    };
    const key = searchCacheKey(parameters);
    if (searchMemory.has(key)) return clone(searchMemory.get(key));
    if (!session) {
      const cached = await idbGet(SEARCH_STORE, key);
      if (cached) {
        searchMemory.set(key, cached);
        return clone(cached);
      }
      throw new Error("Scanner search is unavailable and no matching cached page exists.");
    }
    const url = new URL(session.searchProxyUrl, window.location.href);
    for (const [name, value] of Object.entries(parameters)) {
      if (value !== "") url.searchParams.set(name, String(value));
    }
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`Scanner recipe search returned HTTP ${response.status}.`);
    }
    const result = await response.json();
    if (
      result?.record !== "search-result" ||
      authorityToken({ authority: result.authority }) !== authorityToken()
    ) {
      throw new Error("Scanner recipe search returned a stale authority.");
    }
    const normalized = {
      record: "search-result",
      authority: clone(result.authority),
      cursor: result.cursor ?? null,
      nextCursor: result.nextCursor ?? null,
      complete: result.complete === true,
      entries: (Array.isArray(result.entries) ? result.entries : []).map(entry => ({
        ...clone(entry),
        definition: searchDefinition(entry)
      }))
    };
    searchMemory.set(key, normalized);
    await idbPut(SEARCH_STORE, key, clone(normalized));
    return clone(normalized);
  }

  async function cachedResolve(request) {
    // Recipes are executable only together with the exact transitive type
    // closure returned in the same verified resolve transaction.  Until that
    // closure is stored as an atomic bundle, never synthesize a partial result
    // from individually cached records.
    return null;
  }

  async function resolveOne(request) {
    if (!session) {
      const cached = await cachedResolve(request);
      if (cached) return cached;
      throw new Error("Scanner recipe resolution is unavailable and the exact verified result is not cached.");
    }
    const body = asciiJsonStringify(request);
    if (textEncoder.encode(body).byteLength > MAX_RESOLVE_BODY_BYTES) {
      throw new Error("Scanner recipe resolve request exceeds 256 KiB.");
    }
    const response = await fetch(session.resolveProxyUrl, {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/x-ndjson",
        "Content-Type": "application/json; charset=utf-8"
      },
      body
    });
    if (response.status === 409) {
      const error = new Error(
        "The scanner recipe authority changed during resolution."
      );
      error.code = "RML_RECIPE_AUTHORITY_STALE";
      throw error;
    }
    if (!response.ok) {
      throw new Error(`Scanner recipe resolve returned HTTP ${response.status}.`);
    }
    return parseResolveResponse(response, request);
  }

  async function resolve(source) {
    let allowCached = true;
    const attemptedAuthorities = new Set();
    while (true) {
      await synchronize({ allowCached });
      allowCached = false;
      const requestAuthority = authorityToken();
      if (attemptedAuthorities.has(requestAuthority)) {
        const error = new Error(
          "The scanner recipe authority repeated without allowing the resolution transaction to commit. The authority cycle was stopped without imposing a retry or time limit."
        );
        error.code =
          "RML_RECIPE_AUTHORITY_CYCLE";
        throw error;
      }
      attemptedAuthorities.add(requestAuthority);
      const normalized = normalizeResolveRequest({
        ...source,
        authorityToken: requestAuthority
      });
      const batches = splitResolveRequest(normalized, manifest?.limits || {});
      if (batches.length === 0) {
        throw new Error("Scanner recipe resolve has no selectors.");
      }
      const combined = {
        header: { authority: clone(manifest.authority) },
        commit: { complete: true, batches: batches.length },
        recipes: new Map(),
        typeContracts: new Map(),
        typeReferences: new Map(),
        semanticResolutions: new Map(),
        missing: [],
        missingTypeContracts: [],
        cached: true
      };
      try {
        for (const batch of batches) {
          if (authorityToken() !== requestAuthority) {
            const error = new Error(
              "The scanner recipe authority changed during a batched resolution."
            );
            error.code = "RML_RECIPE_AUTHORITY_STALE";
            throw error;
          }
          const stage = await resolveOne(batch);
          if (authorityToken(stage.header) !== requestAuthority) {
            const error = new Error(
              "The scanner returned a mixed-authority recipe batch."
            );
            error.code = "RML_RECIPE_AUTHORITY_STALE";
            throw error;
          }
          mergeStage(combined, stage);
          combined.cached = combined.cached && stage.cached === true;
        }
      } catch (error) {
        if (
          error?.code === "RML_RECIPE_AUTHORITY_STALE"
        ) {
          continue;
        }
        throw error;
      }
      // No staged record becomes visible until every batch has been verified
      // under the same indivisible authority.
      for (const [key, value] of combined.recipes) recipes.set(key, value);
      for (const [key, value] of combined.typeContracts) typeContracts.set(key, value);
      for (const [key, value] of combined.typeReferences) typeReferences.set(key, value);
      for (const [key, value] of combined.semanticResolutions) semanticResolutions.set(key, value);
      return combined;
    }
  }

  async function selectorIdFor(contract, genericBindings = {}) {
    const digest = await semanticContractDigest({ contract, genericBindings });
    return `semantic.${digest}`;
  }

  function publicState() {
    return Object.freeze({
      version: VERSION,
      protocol: PROTOCOL,
      protocolVersion: PROTOCOL_VERSION,
      available: Boolean(manifest),
      live: Boolean(session),
      authorityToken: authorityToken(),
      recipeFingerprint: recipeFingerprint(),
      assemblyFingerprint: assemblyFingerprint(),
      engineVersion: engineVersion(),
      recipeCount: Math.max(0, Number(manifest?.authority?.operatorRecipeCount) || 0),
      hydratedRecipeCount: recipes.size,
      hydratedTypeContractCount: typeContracts.size,
      hydratedTypeReferenceCount: typeReferences.size
    });
  }

  Object.defineProperty(window, "RMLOperatorRecipeCatalogV2", {
    value: Object.freeze({
      version: VERSION,
      moduleId: MODULE_ID,
      protocol: PROTOCOL,
      protocolVersion: PROTOCOL_VERSION,
      synchronize,
      search,
      resolve,
      selectorIdFor,
      semanticContractDigest,
      getManifest: () => clone(manifest),
      getSession: () => clone(session),
      getState: publicState,
      getRecipes: () => new Map(recipes),
      getTypeContracts: () => new Map(typeContracts),
      getTypeReferences: () => new Map(typeReferences),
      getSemanticResolutions: () => new Map(semanticResolutions),
      asciiJsonStringify,
      canonicalStringify
    }),
    writable: false,
    enumerable: true,
    configurable: true
  });
})();
