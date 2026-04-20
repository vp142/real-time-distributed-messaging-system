import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsNotEmpty,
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
  @IsNotEmpty()
  name?: string;

  @IsEnum(CreateChatType)
  type: CreateChatType;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  memberIds: string[];
}
