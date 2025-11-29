# EdgeNode Dockerfile
FROM node:20-alpine

# 작업 디렉토리 설정
WORKDIR /app

# package.json 복사
COPY package.json ./

# 의존성 설치
RUN npm install --production

# 소스 코드 복사
COPY . .

# 환경 변수 설정
ENV NODE_ENV=production

# 애플리케이션 실행
CMD ["npm", "start"]

