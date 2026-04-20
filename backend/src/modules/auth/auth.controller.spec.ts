import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;

  const authService = {
    register: jest.fn(),
    login: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('delegates register to AuthService', async () => {
    authService.register.mockResolvedValue({
      message: 'User registered successfully',
    });

    const dto = {
      name: 'User 1',
      email: 'user1@example.com',
      password: 'password123',
    };

    await controller.register(dto);

    expect(authService.register).toHaveBeenCalledWith(dto);
  });

  it('delegates login to AuthService', async () => {
    authService.login.mockResolvedValue({
      message: 'Login successful',
    });

    const dto = {
      email: 'user1@example.com',
      password: 'password123',
    };

    await controller.login(dto);

    expect(authService.login).toHaveBeenCalledWith(dto);
  });
});
