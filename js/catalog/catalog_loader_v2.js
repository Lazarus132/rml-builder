(() => {
  "use strict";

  const MODULE_ID = "1.24.40-scanner-v2-only";
  const LOADER_VERSION = 95;
  const FACTORY_VERSION = 41;
  const FIRST_SCANNER_PORT = 42719;
  const LAST_SCANNER_PORT = 42725;
  const scriptUrl = document.currentScript?.src || window.location.href;
  const moduleUrl = name => new URL(name, scriptUrl).href;
  const recipeClientUrl = moduleUrl(
    "operator_recipe_catalog_v2.js?v=1.24.40-scanner-v2-only&fixpoint-rev=2"
  );
  const modNodesUrl = moduleUrl(
    "mod_nodes.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&single-type-authority=1&i18n-rev=1"
  );
  const performanceNodesUrl = moduleUrl(
    "universal_performance_nodes.js?v=1.24.84-export-snapshot-hook-projection-readable-types-no-fixed-resonite-no-auto&i18n-rev=1"
  );
  const visualCSharpUrl = moduleUrl(
    "../compiler/visual_csharp.js?v=1.24.40-scanner-v2-only&i18n-rev=2&roslyn-inspector=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1"
  );
  const apiNodesUrl = moduleUrl(
    "api_nodes.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&target-owner=8&factory=43&inherited-demand=1&type-authority=1&i18n-rev=1&wired-generic-types=1&dynamic-type-publication=2&generic-type-guidance=1"
  );

  let resolveRegistryReady;
  let registryResolved = false;
  const registryReady = window.RMLNodeRegistryReady || new Promise(resolve => {
    resolveRegistryReady = value => {
      if (registryResolved) return;
      registryResolved = true;
      resolve(value);
    };
  });
  if (!window.RMLNodeRegistryReady) {
    Object.defineProperty(window, "RMLNodeRegistryReady", {
      value: registryReady,
      writable: false,
      enumerable: true,
      configurable: true
    });
  }
  const previousRegistryResolver = window.__rmlResolveNodeRegistryReady;
  window.__rmlResolveNodeRegistryReady = registry => {
    try {
      previousRegistryResolver?.(registry);
    } catch (error) {
      console.warn("The previous node-registry readiness callback failed.", error);
    }
    resolveRegistryReady?.(registry);
  };
  if (window.RMLModNodeRegistry) {
    window.__rmlResolveNodeRegistryReady(window.RMLModNodeRegistry);
  }

  function loadScript(url, marker, displayName) {
    return new Promise((resolve, reject) => {
      const attribute = `data-rml-${marker}`;
      const existing = document.querySelector(`script[${attribute}="true"]`);
      if (existing) {
        if (existing.dataset.loaded === "true") {
          resolve(true);
          return;
        }
        existing.addEventListener("load", () => resolve(true), { once: true });
        existing.addEventListener(
          "error",
          () => reject(new Error(`${displayName} could not be loaded.`)),
          { once: true }
        );
        return;
      }
      const script = document.createElement("script");
      script.src = url;
      script.async = false;
      script.setAttribute(attribute, "true");
      script.addEventListener("load", () => {
        script.dataset.loaded = "true";
        resolve(true);
      }, { once: true });
      script.addEventListener(
        "error",
        () => reject(new Error(`Could not load ${displayName} from ${url}`)),
        { once: true }
      );
      document.body.appendChild(script);
    });
  }

  async function ensureRecipeClient() {
    if (!window.RMLOperatorRecipeCatalogV2) {
      await loadScript(
        recipeClientUrl,
        "operator-recipe-catalog-v2",
        "operator_recipe_catalog_v2.js"
      );
    }
    const client = window.RMLOperatorRecipeCatalogV2;
    if (
      client?.moduleId !== MODULE_ID ||
      typeof client.synchronize !== "function" ||
      typeof client.resolve !== "function" ||
      typeof client.search !== "function"
    ) {
      throw new Error("The scanner recipe-v2 client is unavailable.");
    }
    return client;
  }

  async function ensureApiNodesModuleLoaded() {
    await loadScript(apiNodesUrl, "api-nodes", "api_nodes.js");
    const controller = window.RMLApiNodeFactoryController;
    if (
      Number(controller?.factoryVersion) !== FACTORY_VERSION ||
      typeof controller?.rebuild !== "function" ||
      typeof controller?.ensureUnavailableOperator !== "function"
    ) {
      throw new Error(
        "The API node factory does not expose the recipe-v2 capabilities."
      );
    }
    return controller;
  }

  let activeCatalog = null;
  const palettePageState = new Map();
  let palettePageAuthorityToken = "";
  const MAX_PALETTE_PAGE_STATES = 64;
  for (const name of ["RMLResoniteApiCatalog", "RMLFrooxComponentCatalog"]) {
    Object.defineProperty(window, name, {
      get: () => activeCatalog,
      enumerable: true,
      configurable: true
    });
  }

  function manifestAuthority(manifest) {
    return manifest?.authority && typeof manifest.authority === "object"
      ? manifest.authority
      : {};
  }

  function catalogSnapshot(client) {
    const manifest = client.getManifest();
    if (!manifest) return null;
    const authority = manifestAuthority(manifest);
    return {
      operatorRecipeDemandV2: true,
      declaredMembersOnly: true,
      schemaVersion: 10,
      authorityToken: String(authority.authorityToken || ""),
      operatorRecipeFingerprint: String(
        authority.operatorRecipeFingerprint || ""
      ),
      assemblyFingerprint: String(authority.assemblyFingerprint || ""),
      // Compatibility field for the unchanged generic factory transaction.
      // Its value is the v2 recipe fingerprint, never the removed v1 catalog.
      catalogFingerprint: String(authority.operatorRecipeFingerprint || ""),
      engineVersion: String(
        manifest.engineVersion || client.getState()?.engineVersion || "unknown"
      ),
      scannerVersion: String(authority.scannerVersion || ""),
      protocol: String(authority.protocol || ""),
      protocolVersion: Number(authority.protocolVersion) || 0,
      recipeContractVersion: Number(authority.schemaVersion) || 0,
      semanticReconcileContractVersion:
        Number(authority.semanticReconcileContractVersion) || 0,
      semanticReconcileAlgorithm: String(
        authority.semanticReconcileAlgorithm || ""
      ),
      reloadSafetyCompatible: true,
      catalogSource: "scanner-recipe-v2",
      catalogDemandPartial: true,
      catalogDemandRequiredOperatorIds: [
        ...client.getRecipes().keys()
      ],
      assemblies: Array.isArray(manifest.assemblies)
        ? structuredClone(manifest.assemblies)
        : [],
      operatorRecipes: [...client.getRecipes().values()],
      typeContracts: [...client.getTypeContracts().values()],
      typeReferences: [...client.getTypeReferences().values()]
    };
  }

  function catalogPublication(nextCatalog) {
    const previous = activeCatalog;
    let committed = false;
    return {
      commit() {
        activeCatalog = nextCatalog;
        committed = true;
        return true;
      },
      verify() {
        return committed && activeCatalog === nextCatalog;
      },
      rollback() {
        activeCatalog = previous;
        committed = false;
        return true;
      },
      notify() {
        document.dispatchEvent(new CustomEvent("rml-catalog:changed", {
          detail: nextCatalog
        }));
      }
    };
  }

  let activationPromise = Promise.resolve(null);
  async function activateHydratedCatalog(client) {
    const snapshot = catalogSnapshot(client);
    if (!snapshot || snapshot.operatorRecipes.length === 0) {
      return null;
    }
    const controller = await ensureApiNodesModuleLoaded();
    activationPromise = activationPromise
      .catch(() => null)
      .then(() => controller.rebuild(snapshot, {
        createCatalogPublication: catalogPublication
      }));
    const report = await activationPromise;
    if (
      report?.verificationPassed !== true ||
      String(report.catalogFingerprint || "") !==
        String(snapshot.catalogFingerprint || "")
    ) {
      throw new Error(
        "The scanner recipe factory was not published under the active authority."
      );
    }
    return { snapshot, report };
  }

  function clone(value) {
    return value == null ? value : structuredClone(value);
  }

  function portableContract(requirement) {
    const value = requirement?.apiContract;
    if (
      !value ||
      typeof value !== "object" ||
      ![4, 5].includes(Number(value.schemaVersion))
    ) {
      return null;
    }
    return clone(value);
  }

  function genericBindings(requirement, contract) {
    const result = {};
    for (const [key, value] of Object.entries(contract?.genericBindings || {})) {
      const csType = String(value || "").trim();
      if (csType) result[String(key)] = csType;
    }
    for (const [key, value] of Object.entries(requirement?.nodeParameters || {})) {
      const match = /^(?:api)?(ownerGeneric|generic)(\d+)$/i.exec(key);
      const csType = String(value || "").trim();
      if (!match || !csType) continue;
      const scope = match[1].toLowerCase() === "ownergeneric"
        ? "ownerGeneric"
        : "generic";
      const normalizedKey = `${scope}${Number(match[2])}`;
      if (
        result[normalizedKey] &&
        result[normalizedKey] !== csType
      ) {
        const error = new Error(
          `Conflicting generic binding '${normalizedKey}'.`
        );
        error.code = "RML_RECIPE_GENERIC_BINDING_CONFLICT";
        throw error;
      }
      result[normalizedKey] = csType;
    }
    return result;
  }

  function verifiedCandidate(resolution, recipes, authorityToken) {
    if (
      resolution?.status !== "unique" ||
      !Array.isArray(resolution.candidates) ||
      resolution.candidates.length !== 1
    ) {
      return null;
    }
    const candidate = resolution.candidates[0];
    const recipe = recipes.get(String(candidate?.operatorId || ""));
    const proof = candidate?.proof;
    if (
      !recipe ||
      recipe.declaredOnly !== true ||
      recipe.source?.projection !== "declared" ||
      String(recipe.operatorId || "") !== String(candidate.operatorId || "") ||
      String(recipe.stableContractId || "") !==
        String(candidate.stableContractId || "") ||
      String(proof?.authorityToken || "") !== authorityToken ||
      !String(proof?.requestedOwner || "").trim() ||
      !String(proof?.declaredOwner || "").trim() ||
      !String(proof?.proofHash || "").trim()
    ) {
      return null;
    }
    return { candidate, recipe, proof };
  }

  function portMap(rows) {
    const result = {};
    for (const row of Array.isArray(rows) ? rows : []) {
      const from = String(row?.requestedPortId || "").trim();
      const to = String(row?.recipePortId || "").trim();
      if (from && to) result[from] = to;
    }
    return result;
  }

  function recipeBindingPatch(recipe, proof) {
    const patch = {};
    const apply = (rows, substitutions, prefix) => {
      const byKey = new Map(
        (Array.isArray(substitutions) ? substitutions : [])
          .map(value => [String(value?.key || ""), String(value?.csType || "")])
      );
      for (const generic of Array.isArray(rows) ? rows : []) {
        const csType = byKey.get(String(generic?.substitutionKey || ""));
        if (!csType) continue;
        patch[`api${prefix}${Math.max(0, Number(generic?.position) || 0)}`] = csType;
      }
    };
    apply(recipe?.generics?.owner, proof?.ownerSubstitutions, "OwnerGeneric");
    apply(recipe?.generics?.member, proof?.memberSubstitutions, "Generic");
    return patch;
  }

  function specializeProofType(value, proof) {
    let result = String(value || "");
    for (const substitution of [
      ...(Array.isArray(proof?.ownerSubstitutions)
        ? proof.ownerSubstitutions
        : []),
      ...(Array.isArray(proof?.memberSubstitutions)
        ? proof.memberSubstitutions
        : [])
    ]) {
      const key = String(substitution?.key || "");
      if (key) {
        result = result.split(key).join(String(substitution?.csType || ""));
      }
    }
    return result;
  }

  function freshContract(definition, requirement, proof, recipe, bindingPatch) {
    const contract = clone(definition?.apiVerification || {});
    const oldContract = requirement?.apiContract || {};
    const requestedOwner = String(proof.requestedOwner).trim();
    const declaredOwner = String(proof.declaredOwner).trim();
    const specialize = value => specializeProofType(value, proof);
    contract.schemaVersion = 5;
    contract.nodeId = String(recipe.operatorId || "");
    contract.stableContractId = String(recipe.stableContractId || "");
    // The portable semantic contract's owner is the scanner-proven requested
    // invocation owner.  The scanner uses this field on every later reconcile
    // to re-prove the ancestry path to the separately stored declared owner.
    contract.ownerType = requestedOwner;
    contract.ownerTypeTemplate = requestedOwner;
    contract.requestedOwner = requestedOwner;
    contract.requestedOwnerTypeTemplate = requestedOwner;
    contract.declaredOwner = declaredOwner;
    contract.parameters = (Array.isArray(contract.parameters)
      ? contract.parameters
      : []).map(parameter => {
      const type = specialize(parameter?.typeTemplate || parameter?.type);
      return { ...parameter, type, typeTemplate: type };
    });
    const returnType = specialize(
      contract.returnTypeTemplate || contract.returnType
    );
    contract.returnType = returnType;
    contract.returnTypeTemplate = returnType;
    for (const key of [
      "ownerGenericParameters",
      "methodGenericParameters"
    ]) {
      contract[key] = (Array.isArray(contract[key])
        ? contract[key]
        : []).map(generic => ({
        ...generic,
        constraints: (Array.isArray(generic?.constraints)
          ? generic.constraints
          : []).map(specialize),
        constraintTemplates: (Array.isArray(generic?.constraintTemplates)
          ? generic.constraintTemplates
          : Array.isArray(generic?.constraints)
            ? generic.constraints
            : []).map(specialize)
      }));
    }
    for (const key of ["inputPorts", "outputPorts"]) {
      contract[key] = (Array.isArray(contract[key])
        ? contract[key]
        : []).map(port => {
        const csType = port?.role === "input:target"
          ? requestedOwner
          : specialize(port?.csTypeTemplate || port?.csType);
        return { ...port, csType, csTypeTemplate: csType };
      });
    }
    contract.genericBindings = Object.fromEntries(
      Object.entries(bindingPatch).map(([key, value]) => [
        key.startsWith("apiOwnerGeneric")
          ? key.replace(/^apiOwnerGeneric/, "ownerGeneric")
          : key.replace(/^apiGeneric/, "generic"),
        value
      ])
    );
    // The proof is verified and consumed for this occurrence migration, but
    // is request-shape dependent (an added optional generic port legitimately
    // changes its port map on the first canonical save).  Persist only the
    // canonical scanner contract and concrete substitutions; every import and
    // sync obtains a fresh proof under the current authority.
    delete contract.semanticProof;
    // The flattened schema-5 identity/signature/generic/port fields above are
    // the persisted semantic contract.  Keeping the complete recipe again in
    // every node would multiply identical scanner payloads throughout a
    // project without adding authority or verification information.
    delete contract.scannerRecipe;
    contract.enumValue = String(
      Object.prototype.hasOwnProperty.call(
        requirement?.nodeParameters || {},
        "value"
      )
        ? requirement.nodeParameters.value ?? ""
        : oldContract.enumValue || ""
    );
    contract.enumDefaultValue = String(contract.enumDefaultValue || "");
    // apiVerification's fingerprint belongs to the unspecialized declared
    // recipe.  Requested-owner semantics, proof substitutions and enum values
    // specialize that recipe, so retaining the old fingerprint would be a
    // false integrity claim.  The scanner derives and proves the semantic
    // selector from the complete contract on every import and scanner sync.
    delete contract.contractFingerprint;
    return contract;
  }

  async function semanticReconcile(requiredNodes, { onContractResolution } = {}) {
    const client = await ensureRecipeClient();
    await client.synchronize({ allowCached: true });
    const authorityToken = String(client.getState()?.authorityToken || "");
    if (palettePageAuthorityToken !== authorityToken) {
      palettePageState.clear();
      palettePageAuthorityToken = authorityToken;
    }
    const selectorRows = [];
    const requirementsBySelector = new Map();
    const unresolved = [];
    for (const requirement of Array.isArray(requiredNodes) ? requiredNodes : []) {
      const contract = portableContract(requirement);
      if (!contract) {
        unresolved.push({
          ...clone(requirement),
          failure: { reason: "missing-schema-4-or-5-api-contract" }
        });
        continue;
      }
      let bindings;
      try {
        bindings = genericBindings(requirement, contract);
      } catch (error) {
        unresolved.push({
          ...clone(requirement),
          failure: {
            reason: error?.code || "conflicting-generic-binding",
            message: String(error?.message || error)
          }
        });
        continue;
      }
      const selectorId = await client.selectorIdFor(contract, bindings);
      if (!requirementsBySelector.has(selectorId)) {
        requirementsBySelector.set(selectorId, []);
        selectorRows.push({ selectorId, contract, genericBindings: bindings });
      }
      requirementsBySelector.get(selectorId).push(requirement);
    }
    if (selectorRows.length === 0) {
      return {
        client,
        authorityToken,
        nodeMigrations: [],
        migrations: {},
        portMigrations: {},
        unresolved
      };
    }
    onContractResolution?.({
      title: "Scanner API recipes",
      message: `${selectorRows.length} API contracts are being verified by the scanner.`,
      detail: "Every API contract is checked; existing IDs do not bypass proof.",
      progress: 0.25
    });
    const result = await client.resolve({ semanticContracts: selectorRows });
    const resolutionStatusCounts = { unique: 0, ambiguous: 0, none: 0, missing: 0 };
    for (const selector of selectorRows) {
      const status = String(
        result.semanticResolutions.get(selector.selectorId)?.status || "missing"
      );
      resolutionStatusCounts[status] =
        (Number(resolutionStatusCounts[status]) || 0) + 1;
    }
    onContractResolution?.({
      title: "Scanner API recipes",
      message: `${resolutionStatusCounts.unique} of ${selectorRows.length} API contracts have one scanner proof.`,
      detail: `${resolutionStatusCounts.ambiguous} ambiguous, ${resolutionStatusCounts.none} absent, ${resolutionStatusCounts.missing} missing from the verified response. The node factory is now being rebuilt.`,
      progress: 0.55
    });
    const activeToken = String(client.getState()?.authorityToken || "");
    if (!activeToken || activeToken !== authorityToken) {
      throw new Error("The scanner recipe authority changed during import reconciliation.");
    }
    const activated = await activateHydratedCatalog(client);
    if (!activated) {
      throw new Error("The scanner returned no recipes for the project contracts.");
    }
    const definitions = window.RMLModNodeRegistry?.getNodeDefinitions?.() || {};
    const recipes = client.getRecipes();
    const nodeMigrations = [];
    const migrations = {};
    const portMigrations = {};
    for (const [selectorId, grouped] of requirementsBySelector) {
      const resolution = result.semanticResolutions.get(selectorId);
      const verified = verifiedCandidate(resolution, recipes, activeToken);
      if (!verified) {
        for (const requirement of grouped) {
          unresolved.push({
            ...clone(requirement),
            failure: {
              reason: String(resolution?.status || "none"),
              reasonCodes: clone(resolution?.reasonCodes || [])
            }
          });
        }
        continue;
      }
      const { candidate, recipe, proof } = verified;
      const definition = definitions[candidate.operatorId];
      if (
        definition?.scannerRecipeVerified !== true ||
        String(definition?.apiStableContractId || "") !==
          String(candidate.stableContractId || "")
      ) {
        for (const requirement of grouped) {
          unresolved.push({
            ...clone(requirement),
            failure: { reason: "verified-recipe-definition-not-published" }
          });
        }
        continue;
      }
      const inputs = portMap(proof.inputPortMap);
      const outputs = portMap(proof.outputPortMap);
      const bindingPatch = recipeBindingPatch(recipe, proof);
      for (const requirement of grouped) {
        const currentGenericParameterKeys = Object.keys(
          requirement?.nodeParameters || {}
        ).filter(key =>
          /^(?:api)?(?:ownerGeneric|generic)\d+$/i.test(key)
        );
        const parametersRemove = currentGenericParameterKeys.filter(key =>
          !Object.prototype.hasOwnProperty.call(bindingPatch, key)
        );
        const nextContract = freshContract(
          definition,
          requirement,
          proof,
          recipe,
          bindingPatch
        );
        for (const reference of Array.isArray(requirement.nodeReferences)
          ? requirement.nodeReferences
          : []) {
          nodeMigrations.push({
            path: String(reference?.path || "runtime-root"),
            nodeId: String(reference?.nodeId || ""),
            fromOperatorId: String(requirement.operatorId || ""),
            operatorId: String(candidate.operatorId || ""),
            inputMap: clone(inputs),
            outputMap: clone(outputs),
            parametersPatch: clone(bindingPatch),
            parametersRemove: clone(parametersRemove),
            apiContract: clone(nextContract),
            scannerProof: clone(proof),
            clearUnavailableApiRecovery: true
          });
        }
        // Migration is deliberately occurrence-scoped.  The same historical
        // operator ID may carry different concrete generic bindings, so a
        // family-wide oldId -> newId rewrite is not authoritative.
      }
    }
    for (const requirement of unresolved) {
      const id = String(requirement?.operatorId || "");
      if (id) {
        window.RMLApiNodeFactoryController?.ensureUnavailableOperator?.(
          id,
          requirement.apiContract,
          requirement
        );
      }
    }
    const unresolvedReasons = Object.create(null);
    for (const requirement of unresolved) {
      const reason = String(requirement?.failure?.reason || "unknown");
      unresolvedReasons[reason] = (Number(unresolvedReasons[reason]) || 0) + 1;
    }
    console.info("[RML recipe v2] Real semantic reconciliation result", {
      authorityToken: activeToken,
      requestedContractCount: selectorRows.length,
      requestedOccurrenceCount: [...requirementsBySelector.values()]
        .reduce((total, values) => total + values.reduce(
          (count, requirement) => count + (Array.isArray(requirement?.nodeReferences)
            ? requirement.nodeReferences.length
            : 0),
          0
        ), 0),
      resolutionStatusCounts,
      publishedRecipeCount: recipes.size,
      publishedDefinitionCount: Object.values(definitions)
        .filter(definition => definition?.scannerRecipeVerified === true).length,
      nodeMigrationCount: nodeMigrations.length,
      unresolvedCount: unresolved.length,
      unresolvedReasons
    });
    onContractResolution?.({
      title: "Scanner API recipes",
      message: `${nodeMigrations.length} node occurrences were proof-verified.`,
      detail: unresolved.length > 0
        ? `${unresolved.length} contracts remain visibly unavailable.`
        : "All requested contracts have one declared scanner recipe.",
      progress: 1
    });
    return {
      client,
      authorityToken: activeToken,
      nodeMigrations,
      migrations,
      portMigrations,
      unresolved
    };
  }

  async function ensureForImport(options = {}) {
    await baseModNodesReady;
    const requiredNodes = Array.isArray(options.requiredNodes)
      ? options.requiredNodes
      : [];
    if (requiredNodes.length === 0) {
      const client = await ensureRecipeClient();
      await client.synchronize({ allowCached: true });
      return Object.freeze({
        scannerSemanticV2: true,
        required: false,
        verified: true,
        available: true,
        live: client.getState()?.live === true,
        source: "scanner-recipe-v2",
        migrations: Object.freeze({}),
        portMigrations: Object.freeze({}),
        nodeMigrations: Object.freeze([]),
        unresolved: 0,
        unresolvedRequirements: Object.freeze([])
      });
    }
    const reconciled = await semanticReconcile(requiredNodes, options);
    const state = reconciled.client.getState();
    return Object.freeze({
      scannerSemanticV2: true,
      required: true,
      verified: reconciled.unresolved.length === 0,
      available: true,
      live: state.live === true,
      cacheSatisfied: false,
      cacheFallback: false,
      liveAttempted: true,
      source: "scanner-recipe-v2",
      authorityToken: state.authorityToken,
      catalogFingerprint: state.recipeFingerprint,
      engineVersion: state.engineVersion,
      migrations: Object.freeze(reconciled.migrations),
      portMigrations: Object.freeze(reconciled.portMigrations),
      nodeMigrations: Object.freeze(reconciled.nodeMigrations),
      unresolved: reconciled.unresolved.length,
      unresolvedRequirements: Object.freeze(reconciled.unresolved),
      failureLabels: Object.freeze(
        reconciled.unresolved.map(value =>
          String(value?.failure?.reason || "unavailable scanner recipe")
        )
      )
    });
  }

  async function ensureOperators(operatorIds) {
    const client = await ensureRecipeClient();
    const ids = [...new Set((Array.isArray(operatorIds) ? operatorIds : [])
      .map(value => String(value?.operatorId || value || "").trim())
      .filter(Boolean))];
    if (ids.length === 0) return { resolved: [], missing: [] };
    const result = await client.resolve({ operatorIds: ids });
    await activateHydratedCatalog(client);
    const definitions = window.RMLModNodeRegistry?.getNodeDefinitions?.() || {};
    return {
      resolved: ids.filter(id => definitions[id]?.scannerRecipeVerified === true),
      missing: ids.filter(id => definitions[id]?.scannerRecipeVerified !== true),
      result
    };
  }

  async function queryPalette(query = {}) {
    const client = await ensureRecipeClient();
    await client.synchronize({ allowCached: true });
    const authorityToken = String(client.getState()?.authorityToken || "");
    const filters = {
      q: String(query.q ?? query.query ?? query.searchText ?? "").trim(),
      kind: String(query.kind || "").trim(),
      memberName: String(query.memberName || "").trim(),
      memberDeclaringType: String(query.memberDeclaringType || "").trim(),
      declaringOwner: String(query.declaringOwner || "").trim()
    };
    const group = String(query.group || "").trim();
    const showAdvanced = query.showAdvanced === true;
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
    const limit = Math.max(1, Math.min(100, Number(query.limit) || 100));
    const key = JSON.stringify({ authorityToken, ...filters, group, showAdvanced });
    let page = palettePageState.get(key);
    if (!page) {
      while (palettePageState.size >= MAX_PALETTE_PAGE_STATES) {
        const oldestKey = palettePageState.keys().next().value;
        if (oldestKey === undefined) break;
        palettePageState.delete(oldestKey);
      }
      page = {
        entries: [],
        seen: new Set(),
        nextCursor: "",
        complete: false,
        started: false
      };
      palettePageState.set(key, page);
    }
    const visible = row => {
      const definition = row?.definition || {};
      return definition.hiddenFromPalette !== true &&
        (showAdvanced || definition.expertOnly !== true) &&
        (!group || String(definition.group || "") === group);
    };
    const wanted = offset + limit;
    while (!page.complete && page.entries.length < wanted) {
      const requestedCursor = page.started
        ? String(page.nextCursor || "")
        : "";
      const result = await client.search({
        ...filters,
        cursor: requestedCursor,
        limit: 100
      });
      page.started = true;
      for (const entry of result.entries) {
        const operatorId = String(entry?.operatorId || "");
        if (!operatorId || page.seen.has(operatorId)) continue;
        page.seen.add(operatorId);
        if (visible(entry)) page.entries.push(entry);
      }
      page.nextCursor = String(result.nextCursor || "");
      page.complete = result.complete === true ||
        !page.nextCursor ||
        page.nextCursor === requestedCursor;
    }
    const selected = page.entries.slice(offset, wanted);
    return {
      entries: selected.map(entry => ({
        operatorId: String(entry.operatorId || ""),
        definition: entry.definition,
        entry
      })),
      total: page.complete
        ? page.entries.length
        : Math.max(wanted + 1, page.entries.length + 1),
      offset,
      limit,
      revision: authorityToken,
      nextCursor: page.nextCursor || null,
      complete: page.complete
    };
  }

  function demandState() {
    const state = window.RMLOperatorRecipeCatalogV2?.getState?.() || {};
    return Object.freeze({
      mode: "streamed-partial",
      protocol: "rml-catalog-demand-v2",
      protocolVersion: 2,
      authorityToken: String(state.authorityToken || ""),
      catalogFingerprint: String(state.recipeFingerprint || ""),
      engineVersion: String(state.engineVersion || "unknown"),
      recipeCount: Math.max(0, Number(state.recipeCount) || 0),
      hydratedRecipeCount: Math.max(0, Number(state.hydratedRecipeCount) || 0),
      live: state.live === true,
      available: state.available === true
    });
  }

  function updateStatus() {
    const element = document.getElementById("api-catalog-state");
    if (!element) return;
    const state = demandState();
    element.dataset.source = state.live ? "scanner" :
      state.available ? "cache" : "unavailable";
    element.dataset.catalogFingerprint = state.catalogFingerprint;
    element.dataset.engineVersion = state.engineVersion;
    element.title = state.live
      ? `${state.recipeCount.toLocaleString()} scanner-authoritative API recipes`
      : state.available
        ? "Scanner recipe manifest cached; live semantic proof is required."
        : "Scanner recipe authority unavailable.";
    element.textContent = state.live
      ? window.RMLI18n.t("catalog.status.live")
      : state.available
        ? window.RMLI18n.t("js.presentation.925dcc9e0d7e")
        : window.RMLI18n.t("index.text.87602dd154de");
    element.setAttribute("aria-busy", "false");
    element.setAttribute("aria-pressed", String(state.live));
    element.setAttribute(
      "aria-label",
      `${element.textContent}. ${element.title}`
    );
  }

  async function synchronizeLive(options = {}) {
    const client = await ensureRecipeClient();
    options.onProgress?.({
      branch: "recipe-v2",
      phase: "manifest",
      progress: 0.25
    });
    const previous = String(client.getState()?.authorityToken || "");
    const manifest = await client.synchronize({ allowCached: false });
    const next = String(client.getState()?.authorityToken || "");
    updateStatus();
    options.onProgress?.({
      branch: "recipe-v2",
      phase: "ready",
      progress: 1
    });
    window.dispatchEvent(new CustomEvent("rml-scanner-connection", {
      detail: client.getSession()
    }));
    if (String(options.trigger || "") !== "import") {
      window.dispatchEvent(new CustomEvent("rml-recipe-v2-sync-complete", {
        detail: {
          previousAuthorityToken: previous,
          authorityToken: next,
          trigger: String(options.trigger || "explicit-sync")
        }
      }));
    }
    return manifest;
  }

  const catalogReady = ensureRecipeClient()
    .then(client => client.synchronize({ allowCached: true }))
    .then(manifest => {
      updateStatus();
      return manifest;
    })
    .catch(error => {
      console.warn("[RML recipe v2] Scanner authority is not ready yet.", error);
      updateStatus();
      return null;
    });

  const baseModNodesReady = Promise.resolve(registryReady).then(async () => {
    await loadScript(modNodesUrl, "mod-nodes", "mod_nodes.js");
    await loadScript(
      performanceNodesUrl,
      "universal-performance-nodes",
      "universal_performance_nodes.js"
    );
    await loadScript(visualCSharpUrl, "visual-csharp-nodes", "visual_csharp.js");
    await ensureApiNodesModuleLoaded();
    return true;
  });

  const modNodesReady = Promise.all([catalogReady, baseModNodesReady])
    .then(() => true);

  Object.defineProperty(window, "RMLCatalogReady", {
    value: catalogReady,
    writable: false,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(window, "RMLBaseModNodesReady", {
    value: baseModNodesReady,
    writable: false,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(window, "RMLModNodesReady", {
    value: modNodesReady,
    writable: false,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(window, "RMLCatalogScannerPorts", {
    value: Object.freeze({
      first: FIRST_SCANNER_PORT,
      last: LAST_SCANNER_PORT,
      demandProxyPath: "/rml-scanner-demand-v2",
      manifestProxyPath: "/rml-scanner-demand-v2?resource=manifest",
      searchProxyPath: "/rml-scanner-demand-v2?resource=search",
      resolveProxyPath: "/rml-scanner-demand-v2?resource=resolve"
    }),
    writable: false,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(window, "RMLCatalogDemandCache", {
    value: Object.freeze({
      version: 2,
      getPaletteIndex: () => null,
      getPaletteSummary() {
        const state = demandState();
        return {
          totalEntries: state.recipeCount,
          hydratedEntries: state.hydratedRecipeCount,
          groups: []
        };
      },
      queryPalette,
      ensureOperators,
      ensureFull() {
        throw new Error(
          "Recipe-v2 intentionally has no full-catalog browser transfer."
        );
      },
      getState: demandState
    }),
    writable: false,
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(window, "RMLCatalogImportGate", {
    value: Object.freeze({
      version: 15,
      moduleId: MODULE_ID,
      loaderVersion: LOADER_VERSION,
      requiredApiFactoryVersion: FACTORY_VERSION,
      ensureForImport,
      ensureLive: ensureForImport,
      ensureForReplacement: ensureForImport,
      synchronizeLive,
      refreshStatus() {
        updateStatus();
        return String(
          document.getElementById("api-catalog-state")?.dataset?.source || ""
        );
      }
    }),
    writable: false,
    enumerable: true,
    configurable: true
  });
})();
