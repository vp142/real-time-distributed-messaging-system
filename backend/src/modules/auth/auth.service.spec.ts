import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn(),
  compare: jest.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;

  const usersService = {
    findByEmail: jest.fn(),
    create: jest.fn(),
  };

  const jwtService = {
    signAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: JwtService,
          useValue: jwtService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('registers a new user', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    usersService.create.mockResolvedValue({
      id: 'user-1',
      name: 'User 1',
      email: 'user1@example.com',
    });
    jwtService.signAsync.mockResolvedValue('token-1');

    (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-password');

    const result = await service.register({
      name: 'User 1',
      email: 'user1@example.com',
      password: 'password123',
    });

    expect(usersService.findByEmail).toHaveBeenCalledWith('user1@example.com');
    expect(usersService.create).toHaveBeenCalledWith({
      name: 'User 1',
      email: 'user1@example.com',
      passwordHash: 'hashed-password',
    });
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      email: 'user1@example.com',
    });
    expect(result.accessToken).toBe('token-1');
  });

  it('throws when registering an existing email', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'user1@example.com',
    });

    await expect(
      service.register({
        name: 'User 1',
        email: 'user1@example.com',
        password: 'password123',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('logs in a valid user', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      name: 'User 1',
      email: 'user1@example.com',
      passwordHash: 'hashed-password',
    });
    jwtService.signAsync.mockResolvedValue('token-1');

    (bcrypt.compare as jest.Mock).mockResolvedValue(true);

    const result = await service.login({
      email: 'user1@example.com',
      password: 'password123',
    });

    expect(usersService.findByEmail).toHaveBeenCalledWith('user1@example.com');
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      email: 'user1@example.com',
    });
    expect(result.user.email).toBe('user1@example.com');
  });

  it('throws when login credentials are invalid', async () => {
    usersService.findByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'user1@example.com',
      passwordHash: 'hashed-password',
    });

    (bcrypt.compare as jest.Mock).mockResolvedValue(false);

    await expect(
      service.login({
        email: 'user1@example.com',
        password: 'wrong-password',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
