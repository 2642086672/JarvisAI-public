"""Entry point: `python __main__.py [--port 8788] [--allow-lan] [--home DIR]` from the pc-bridge directory."""

import sys

from cli import main

if __name__ == "__main__":
    sys.exit(main())
