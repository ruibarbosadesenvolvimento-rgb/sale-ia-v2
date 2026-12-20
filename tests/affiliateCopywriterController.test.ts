import { gerarCopies } from '../src/modules/afiliados-ia/afiliados-ia.controller';
import { CopywriterService } from '../src/modules/afiliados-ia/services/copywriter.service';

describe('affiliate copy generation request validation', () => {
  const serviceMethod = CopywriterService.prototype.gerarCopies;
  const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

  afterEach(() => {
    CopywriterService.prototype.gerarCopies = serviceMethod;
    jest.restoreAllMocks();
  });

  it('returns 400 for quantity zero rather than silently replacing it with the default', async () => {
    const spy = jest.spyOn(CopywriterService.prototype, 'gerarCopies');
    const res = response();

    await gerarCopies({ body: { produtoId: 'product-1', quantidade: 0 } } as any, res as any);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns 404 when the requested product does not exist', async () => {
    jest.spyOn(CopywriterService.prototype, 'gerarCopies').mockRejectedValue(new Error('Produto nao encontrado'));
    const res = response();

    await gerarCopies({ body: { produtoId: 'missing', quantidade: 3 } } as any, res as any);

    expect(res.status).toHaveBeenCalledWith(404);
  });
});
