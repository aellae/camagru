NAME		= camagru
COMPOSE		= docker compose -p $(NAME)
NODE		= node --disable-warning=ExperimentalWarning
DEV_PORT	= 3000

all: $(NAME)

# Build the image (cached, so nothing is rebuilt if nothing changed) and start the stack.
$(NAME):
	$(COMPOSE) up --build -d
	@echo "App:  http://localhost:$${WEB_PORT:-8088}"
	@echo "Mail: http://localhost:8025"

# Stop and remove the containers, keep the data volumes.
clean:
	$(COMPOSE) down

# Also remove the volumes (database, uploads) and the built image.
fclean:
	$(COMPOSE) down -v --rmi local

re: fclean all

ps:
	$(COMPOSE) ps

logs:
	$(COMPOSE) logs -f

# Fill the running stack with mock data: 8 accounts (password Password123!), photos, newsreels, likes, comments. Development only.
seed:
	$(COMPOSE) exec web $(NODE) src/seed.js

# Run the app on the host with auto-reload (database in ./data), sending mail to the Mailpit container.
dev:
	$(COMPOSE) up -d mail
	@echo "App:  http://localhost:$(DEV_PORT)"
	@echo "Mail: http://localhost:8025"
	PORT=$(DEV_PORT) BASE_URL=http://localhost:$(DEV_PORT) SMTP_HOST=127.0.0.1 SMTP_PORT=1025 \
		$(NODE) --watch src/server.js

test:
	npm test

# Browser tests. Installs Playwright and Chromium into e2e/ on first run.
e2e: e2e/node_modules
	cd e2e && npm test

e2e/node_modules: e2e/package-lock.json
	cd e2e && npm ci && npm run install-browsers
	@touch $@

check: test e2e

help:
	@echo "make          build and start the stack (app :8088, mail :8025)"
	@echo "make dev      run the app on the host with --watch (app :$(DEV_PORT))"
	@echo "make seed     add mock users, pictures, likes and comments to the running stack"
	@echo "make ps       container status"
	@echo "make logs     follow container logs"
	@echo "make test     unit tests (node:test)"
	@echo "make e2e      browser tests (Playwright, installed on first run)"
	@echo "make check    both test suites"
	@echo "make clean    stop the stack, keep data"
	@echo "make fclean   stop the stack, wipe data and image"
	@echo "make re       fclean, then all"

.PHONY: all $(NAME) clean fclean re ps logs seed dev test e2e check help
