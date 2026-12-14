export async function POST(_request: Request): Promise<Response> {
  return Response.json(
    { error: 'POST /api/transactions/batch ainda não implementado (Passo 2).' },
    { status: 501 },
  );
}
