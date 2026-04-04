import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export enum CreateChatType {
  DIRECT = 'DIRECT',
  GROUP = 'GROUP',
}

export class CreateChatDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsEnum(CreateChatType)
  type: CreateChatType;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  memberIds: string[];
}
