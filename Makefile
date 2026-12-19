NAME		= camagru
COMPOSE		= docker compose -p $(NAME)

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

logs:
	$(COMPOSE) logs -f

# Create the demo account (demo / Demo-Pass123) in the running stack. Development only.
seed:
	$(COMPOSE) exec web node --disable-warning=ExperimentalWarning src/seed.js

test:
	npm test

.PHONY: all $(NAME) clean fclean re logs seed test
