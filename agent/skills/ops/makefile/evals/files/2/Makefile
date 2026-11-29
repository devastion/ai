.DEFAULT_GOAL := help
.PHONY: help build lint

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z_-]+:.*?##/ { printf "  %-15s %s\n", $$1, $$2 }' Makefile

build: ## Build the thing
	cc -o app main.c

lint:
	cppcheck main.c

docs.html: README.md ## Render docs
	pandoc README.md -o docs.html

test2: ## Run second suite
	./run_tests.sh
