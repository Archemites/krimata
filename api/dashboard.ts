export async function GET(_request: Request): Promise<Response> {
  return Response.json(
    { error: 'GET /api/dashboard ainda não implementado (Passo 2).' },
    { status: 501 },
  );
}
