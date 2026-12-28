import { handleApi } from "../server/handler.mjs";

export const config = {
  runtime: "nodejs",
  maxDuration: 30,
};

export async function GET(request) {
  return handleApi(request);
}

export async function POST(request) {
  return handleApi(request);
}

export async function DELETE(request) {
  return handleApi(request);
}
