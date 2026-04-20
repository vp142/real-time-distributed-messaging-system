import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

type AuthUser = {
  id: string;
  email: string;
  name: string;
};

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getMe(@CurrentUser() user: AuthUser) {
    const dbUser = await this.usersService.findById(user.id);

    if (!dbUser) {
      return null;
    }

    return {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      createdAt: dbUser.createdAt,
      updatedAt: dbUser.updatedAt,
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  searchUsers(@CurrentUser() user: AuthUser, @Query('q') query = '') {
    return this.usersService.searchUsers(query, user.id);
  }
}
