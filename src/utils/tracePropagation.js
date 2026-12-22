const { getRequestContext } = require("./requestContext");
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
    return addRequest.call(this, request, ...args);
  };
  return agent;
}

module.exports = { childHeaders, instrumentAgent };
