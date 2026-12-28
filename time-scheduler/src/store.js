async function readResponse(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "일정을 불러오거나 저장하지 못했습니다.");
    error.status = response.status;
    throw error;
  }
  return body;
}

export async function loadPlan() {
  const response = await fetch("/api/plan", {
    method: "GET",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  return readResponse(response);
}

export async function savePlan(store) {
  const response = await fetch("/api/plan", {
    method: "PUT",
    cache: "no-store",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      version: 1,
      seedRevision: store.seedRevision || 2,
      blocks: store.blocks,
      events: store.events,
    }),
  });
  return readResponse(response);
}
