"""Installed pytest11 distribution exposing the P0 gate hooks.

Installing this package (``pip install -e jme/p0_gate_dist``) makes pytest load
the gate through an entry point, which is independent of ``pytest.ini`` addopts,
``PYTEST_ADDOPTS`` and ``--noconftest``. That closes the RK-01 residual path
``pytest --noconftest -o addopts=``.
"""
