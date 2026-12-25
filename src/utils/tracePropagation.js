const {
  getRequestContext,
  isRequestDebugEnabled,
  recordUpstreamCall,
} = require("./requestContext");
const { newId } = require("../middleware/traceContext");

function childHeaders() {
  const context = getRequestContext();
  if (!context || !context.propagation || process.env.TRACE_PROPAGATION === "false") return {};
  return {
    traceparent: `00-${context.traceId}-${newId(8)}-${context.flags}`,
    ...(context.tracestate ? { tracestate: context.tracestate } : {}),
  };
}

// Called before the request is written, including SDK calls using these agents.
function instrumentAgent(agent) {
  const addRequest = agent.addRequest;
  agent.addRequest = function (request, ...args) {
    for (const [name, value] of Object.entries(childHeaders())) request.setHeader(name, value);
    if (isRequestDebugEnabled() && request && typeof request.once === "function") {
      const startedAt = process.hrtime.bigint();
      let recorded = false;
      const record = (status) => {
        if (recorded) return;
        recorded = true;
        recordUpstreamCall({
          method: request.method || (args[0] && args[0].method),
          path: request.path || (args[0] && args[0].path),
          status,
          durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
        });
      };
      request.once("response", (response) => record(response.statusCode));
      request.once("error", () => record(null));
    }
    return addRequest.call(this, request, ...args);
  };
  return agent;
}

module.exports = { childHeaders, instrumentAgent };
