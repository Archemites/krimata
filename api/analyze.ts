export async function POST(_request: Request): Promise<Response> {
  return Response.json(
    { error: 'POST /api/analyze ainda não implementado (Passo 3).' },
    { status: 501 },
  );
}
