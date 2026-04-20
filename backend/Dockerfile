FROM node:20

WORKDIR /app

ENV DATABASE_URL=postgresql://postgres:postgres@postgres:5432/messaging_db?schema=public

COPY package*.json ./

RUN npm install

COPY . .

RUN npx prisma generate

RUN npm run build

EXPOSE 3000

CMD ["npm", "run", "start:dev"]
