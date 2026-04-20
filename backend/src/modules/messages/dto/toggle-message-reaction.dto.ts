import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ToggleMessageReactionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  emoji: string;
}
