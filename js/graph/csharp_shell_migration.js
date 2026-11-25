(() => {
  "use strict";

  const MODULE_VERSION = 2;
  const contracts =
    typeof module === "object" && module?.exports
      ? require("../core/csharp_contracts.js")
      : typeof window === "object"
        ? window.RMLCSharpContracts
        : null;

  if (!contracts) {
    throw new Error("RMLCSharpContracts must be loaded before RMLCSharpShellMigration.");
  }

  const targetByPortableKind = Object.freeze(Object.assign(Object.create(null), {
    type: "csharp.typeOf",
    method: "csharp.method.call",
    "property-get": "csharp.member.get",
    "field-get": "csharp.member.get",
    "property-set": "csharp.member.set",
    "field-set": "csharp.member.set"
  }));
  const blockedKinds = new Set([
    "hook-method",
    "event",
    "event-add",
    "event-remove",
    "constructor",
    "enum"
  ]);
  const shellOperatorIds = new Set(Object.values(targetByPortableKind));

  function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function freezeDeep(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    for (const key of Object.keys(value)) freezeDeep(value[key]);
    return Object.freeze(value);
  }

  function migrationError(code, message) {
    const error = new TypeError(String(message || code || "Invalid graph migration."));
    error.code = String(code || "invalid-migration");
    return error;
  }

  function parsePortableContract(value) {
    if (isPlainObject(value)) return value;
    if (typeof value !== "string" || value.trim().charAt(0) !== "{") return null;
    try {
      const parsed = JSON.parse(value);
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function reasonFor(error) {
    return String(error?.code || error?.message || "unsafe-portable-contract")
      .replace(/[\r\n]+/g, " ")
      .slice(0, 240);
  }

  function graphShape(graph) {
    if (
      !graph ||
      typeof graph !== "object" ||
      !Array.isArray(graph.nodes) ||
      !Array.isArray(graph.connections)
    ) {
      throw migrationError(
        "invalid-graph",
        "C# shell migration requires graph nodes and connections arrays."
      );
    }
    const nodesById = new Map();
    for (const node of graph.nodes) {
      if (!node || typeof node !== "object") {
        throw migrationError("invalid-node", "Graph contains a non-object node.");
      }
      const id = String(node.id || "");
      if (!id || nodesById.has(id)) {
        throw migrationError("duplicate-node-id", "Graph node ids must be non-empty and unique.");
      }
      nodesById.set(id, node);
    }
    for (const connection of graph.connections) {
      if (
        !connection ||
        typeof connection !== "object" ||
        !nodesById.has(String(connection.fromNode || "")) ||
        !nodesById.has(String(connection.toNode || "")) ||
        typeof connection.fromPort !== "string" ||
        typeof connection.toPort !== "string"
      ) {
        throw migrationError(
          "invalid-connection",
          "Graph connection endpoints must reference existing nodes and string port ids."
        );
      }
    }
    return { nodesById };
  }

  function preservedParameters(node, key, reference, portContract) {
    const result = {};
    const portLayout = String(node?.parameters?.portLayout || "").trim();
    if (portLayout) result.portLayout = portLayout;
    result[key] = key === "typeRef"
      ? contracts.serializeTypeRef(reference)
      : contracts.serializeMemberRef(reference);
    result.portContract = contracts.serializePortContract(portContract);
    return result;
  }

  function skippedRecord(node, portableKind, reason) {
    return freezeDeep({
      nodeId: String(node?.id || ""),
      operatorId: String(node?.operatorId || ""),
      kind: String(portableKind || ""),
      reason: String(reason || "not-migratable")
    });
  }

  function plannedNode(node) {
    if (node?.kind !== "operator") return { ignored: true };
    const operatorId = String(node.operatorId || "").trim();
    if (shellOperatorIds.has(operatorId)) return { ignored: true };
    if (
      Object.prototype.hasOwnProperty.call(
        node,
        "csharpMigrationProvenance"
      )
    ) {
      return {
        skipped: skippedRecord(
          node,
          String(node.apiContract?.kind || ""),
          "provenance-field-already-present"
        )
      };
    }

    const contract = parsePortableContract(node.apiContract);
    const apiTypeOperator = operatorId.startsWith("api.type.");
    if (!contract) {
      return apiTypeOperator
        ? { skipped: skippedRecord(node, "type", "missing-portable-contract") }
        : { ignored: true };
    }
    const portableKind = String(contract.kind || "").trim();
    if (apiTypeOperator && portableKind !== "type") {
      return {
        skipped: skippedRecord(node, portableKind, "api-type-kind-mismatch")
      };
    }
    const targetOperatorId = Object.prototype.hasOwnProperty.call(
      targetByPortableKind,
      portableKind
    )
      ? targetByPortableKind[portableKind]
      : "";
    if (!targetOperatorId) {
      if (blockedKinds.has(portableKind) || operatorId.startsWith("api.")) {
        return {
          skipped: skippedRecord(
            node,
            portableKind,
            blockedKinds.has(portableKind)
              ? "explicitly-excluded-kind"
              : "unsupported-portable-kind"
          )
        };
      }
      return { ignored: true };
    }
    if (portableKind !== "type" && contract.directExecutable !== true) {
      return {
        skipped: skippedRecord(node, portableKind, "not-direct-executable")
      };
    }

    try {
      const conversionOptions = {
        nodeParameters: isPlainObject(node.parameters) ? node.parameters : {},
        requireDirect: portableKind !== "type"
      };
      const reference = portableKind === "type"
        ? contracts.typeRefFromPortableContract(contract, conversionOptions)
        : contracts.memberRefFromPortableContract(contract, conversionOptions);
      const portContract = contracts.portContractFromPortableContract(
        contract,
        reference,
        conversionOptions
      );
      const referenceKey = portableKind === "type" ? "typeRef" : "memberRef";
      return {
        plan: {
          node,
          nodeId: String(node.id),
          portableKind,
          from: operatorId,
          to: targetOperatorId,
          sourceApiContract: node.apiContract,
          nextParameters: preservedParameters(
            node,
            referenceKey,
            reference,
            portContract
          ),
          inputPortIds: new Set(portContract.inputs.map(port => port.id)),
          outputPortIds: new Set(portContract.outputs.map(port => port.id)),
          stableContractId: String(contract.stableContractId || "")
        }
      };
    } catch (error) {
      return {
        skipped: skippedRecord(node, portableKind, reasonFor(error))
      };
    }
  }

  function buildGraphPlan(graph, path) {
    const shape = graphShape(graph);
    const plansByNodeId = new Map();
    const skipped = [];
    for (const node of graph.nodes) {
      const result = plannedNode(node);
      if (result.plan) plansByNodeId.set(result.plan.nodeId, result.plan);
      if (result.skipped) skipped.push(result.skipped);
    }

    const invalidPlans = new Map();
    for (const connection of graph.connections) {
      const sourcePlan = plansByNodeId.get(String(connection.fromNode));
      const targetPlan = plansByNodeId.get(String(connection.toNode));
      if (
        sourcePlan &&
        !sourcePlan.outputPortIds.has(String(connection.fromPort))
      ) {
        invalidPlans.set(
          sourcePlan.nodeId,
          "connected-output-port-not-preserved:" + String(connection.fromPort)
        );
      }
      if (
        targetPlan &&
        !targetPlan.inputPortIds.has(String(connection.toPort))
      ) {
        invalidPlans.set(
          targetPlan.nodeId,
          "connected-input-port-not-preserved:" + String(connection.toPort)
        );
      }
    }
    for (const [nodeId, reason] of invalidPlans) {
      const plan = plansByNodeId.get(nodeId);
      if (!plan) continue;
      skipped.push(skippedRecord(plan.node, plan.portableKind, reason));
      plansByNodeId.delete(nodeId);
    }

    return {
      graph,
      path: String(path || "$"),
      plans: [...plansByNodeId.values()],
      skipped,
      nodeCount: shape.nodesById.size,
      connectionCount: graph.connections.length
    };
  }

  function publicMigrationRecord(plan, graphPath) {
    return freezeDeep({
      path: String(graphPath || "$"),
      nodeId: plan.nodeId,
      kind: plan.portableKind,
      from: plan.from,
      to: plan.to,
      stableContractId: plan.stableContractId
    });
  }

  function publicSkippedRecord(record, graphPath) {
    return freezeDeep({
      path: String(graphPath || "$"),
      nodeId: record.nodeId,
      operatorId: record.operatorId,
      kind: record.kind,
      reason: record.reason
    });
  }

  function reportForGraphPlans(graphPlans, applied) {
    const migrations = [];
    const skipped = [];
    let graphCount = 0;
    for (const graphPlan of graphPlans) {
      graphCount += 1;
      for (const plan of graphPlan.plans) {
        migrations.push(publicMigrationRecord(plan, graphPlan.path));
      }
      for (const record of graphPlan.skipped) {
        skipped.push(publicSkippedRecord(record, graphPlan.path));
      }
    }
    return freezeDeep({
      changed: applied === true && migrations.length > 0,
      planned: applied !== true && migrations.length > 0,
      graphCount,
      migratedNodeCount: applied === true ? migrations.length : 0,
      plannedNodeCount: migrations.length,
      remappedConnectionCount: 0,
      skippedNodeCount: skipped.length,
      migrations,
      skipped
    });
  }

  function propertySnapshot(target, key) {
    return {
      target,
      key,
      hadOwn: Object.prototype.hasOwnProperty.call(target, key),
      descriptor: Object.getOwnPropertyDescriptor(target, key)
    };
  }

  function restoreSnapshot(snapshot) {
    if (snapshot.hadOwn) {
      Object.defineProperty(snapshot.target, snapshot.key, snapshot.descriptor);
    } else {
      delete snapshot.target[snapshot.key];
    }
  }

  function applyProperty(changes, target, key, operation, value) {
    const snapshot = propertySnapshot(target, key);
    changes.push(snapshot);
    if (operation === "delete") {
      if (!delete target[key]) {
        throw migrationError("mutation-failed", "Could not remove legacy portable API contract.");
      }
      return;
    }
    target[key] = value;
    if (target[key] !== value) {
      throw migrationError("mutation-failed", "Could not update migrated C# shell node.");
    }
  }

  function applyGraphPlans(graphPlans) {
    const changes = [];
    try {
      for (const graphPlan of graphPlans) {
        for (const plan of graphPlan.plans) {
          applyProperty(
            changes,
            plan.node,
            "csharpMigrationProvenance",
            "set",
            {
              schemaVersion: 1,
              sourceOperatorId: plan.from,
              sourceApiContract: plan.sourceApiContract
            }
          );
          applyProperty(changes, plan.node, "apiContract", "delete");
          applyProperty(changes, plan.node, "operatorId", "set", plan.to);
          applyProperty(changes, plan.node, "parameters", "set", plan.nextParameters);
        }
      }
    } catch (error) {
      for (let index = changes.length - 1; index >= 0; index -= 1) {
        try {
          restoreSnapshot(changes[index]);
        } catch {
          // Imported project JSON is expected to be writable. Preserve the
          // original mutation failure if a hostile object also blocks rollback.
        }
      }
      throw error;
    }
  }

  function graphPathSegment(base, key, arrayIndex) {
    if (arrayIndex) return base + "[" + key + "]";
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
      ? base + "." + key
      : base + "[" + JSON.stringify(key) + "]";
  }

  function collectProjectGraphs(root) {
    if (!root || typeof root !== "object") {
      throw migrationError("invalid-project", "C# shell migration requires a project or graph object.");
    }
    const result = [];
    const pending = [{ value: root, path: "$" }];
    const visited = new WeakSet();
    while (pending.length > 0) {
      const current = pending.pop();
      const value = current.value;
      if (!value || typeof value !== "object" || visited.has(value)) continue;
      visited.add(value);
      if (Array.isArray(value.nodes) && Array.isArray(value.connections)) {
        result.push({ graph: value, path: current.path });
      }
      if (Array.isArray(value)) {
        for (let index = value.length - 1; index >= 0; index -= 1) {
          pending.push({
            value: value[index],
            path: graphPathSegment(current.path, index, true)
          });
        }
        continue;
      }
      const keys = Object.keys(value);
      for (let index = keys.length - 1; index >= 0; index -= 1) {
        const key = keys[index];
        if (key === "apiContract" || key === "parameters") continue;
        pending.push({
          value: value[key],
          path: graphPathSegment(current.path, key, false)
        });
      }
    }
    return result;
  }

  function planGraph(graph) {
    return reportForGraphPlans([buildGraphPlan(graph, "$")], false);
  }

  function migrateGraph(graph) {
    const graphPlans = [buildGraphPlan(graph, "$")];
    applyGraphPlans(graphPlans);
    return reportForGraphPlans(graphPlans, true);
  }

  function migrateProject(projectOrGraph) {
    const entries = collectProjectGraphs(projectOrGraph);
    const graphPlans = entries.map(entry =>
      buildGraphPlan(entry.graph, entry.path)
    );
    applyGraphPlans(graphPlans);
    return reportForGraphPlans(graphPlans, true);
  }

  function migratableKind(value) {
    return Object.prototype.hasOwnProperty.call(
      targetByPortableKind,
      String(value || "")
    );
  }

  const api = Object.freeze({
    version: MODULE_VERSION,
    migratableKind,
    planGraph,
    migrateGraph,
    migrateProject
  });

  if (typeof module === "object" && module?.exports) {
    module.exports = api;
  }
  if (typeof window === "object") {
    Object.defineProperty(window, "RMLCSharpShellMigration", {
      value: api,
      writable: false,
      enumerable: true,
      configurable: true
    });
  }
})();
