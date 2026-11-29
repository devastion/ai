SCRIPT_NAME := my-tool.sh
INSTALL_DIR := $(HOME)/.local/bin
INSTALL_PATH := $(INSTALL_DIR)/$(SCRIPT_NAME)
SOURCE_PATH := $(CURDIR)/$(SCRIPT_NAME)

.PHONY: help install uninstall status lint test
.DEFAULT_GOAL := help

##@ General

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\nUsage:\n  make \033[36m<target>\033[0m\n"} /^[a-zA-Z_-]+:.*?##/ { printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2 } /^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } ' $(MAKEFILE_LIST)

##@ Installation

install: ## Symlink the script into INSTALL_DIR
	@mkdir -p "$(INSTALL_DIR)"
	@if [ -e "$(INSTALL_PATH)" ] && [ ! -L "$(INSTALL_PATH)" ]; then \
		echo "Error: $(INSTALL_PATH) exists and is not a symlink" >&2; \
		exit 1; \
	fi
	@ln -sfn "$(SOURCE_PATH)" "$(INSTALL_PATH)"
	@echo "Installed: $(INSTALL_PATH) -> $(SOURCE_PATH)"

uninstall: ## Remove the symlink, never a regular file
	@if [ -L "$(INSTALL_PATH)" ]; then \
		rm -f "$(INSTALL_PATH)" && echo "Removed: $(INSTALL_PATH)"; \
	elif [ -e "$(INSTALL_PATH)" ]; then \
		echo "Error: $(INSTALL_PATH) is not a symlink, not removing" >&2; \
		exit 1; \
	else \
		echo "Nothing to remove: $(INSTALL_PATH)"; \
	fi

status: ## Show where the installed symlink points
	@if [ -L "$(INSTALL_PATH)" ]; then readlink "$(INSTALL_PATH)"; \
	elif [ -e "$(INSTALL_PATH)" ]; then echo "Exists but is not a symlink"; \
	else echo "Not installed"; fi

##@ Development

lint: ## Run shellcheck on the script
	shellcheck "$(SCRIPT_NAME)"

test: ## Run the tests
	./test.sh
