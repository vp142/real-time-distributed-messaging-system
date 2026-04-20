import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;

  const prisma = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UsersService(prisma as any);
  });

  it('finds a user by email', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });

    await service.findByEmail('user1@example.com');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'user1@example.com' },
    });
  });

  it('returns an empty array for blank search queries', async () => {
    const result = await service.searchUsers('   ', 'user-1');

    expect(result).toEqual([]);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('searches users by name or email excluding the current user', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-2' }]);

    await service.searchUsers('user', 'user-1');

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        id: {
          not: 'user-1',
        },
        OR: [
          {
            name: {
              contains: 'user',
              mode: 'insensitive',
            },
          },
          {
            email: {
              contains: 'user',
              mode: 'insensitive',
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
      take: 10,
    });
  });
});
