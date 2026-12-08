#!/usr/bin/env python3
"""Regression checks for the multiplayer bot simulator's anti-bot registration flow."""
import importlib.util
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('simular_todos', ROOT / 'tools' / 'simular_todos.py')
SIM = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SIM)

assert SIM.captcha_answer('Quanto é 8 + 5?') == '13'
assert SIM.captcha_answer('Quanto é 9 − 4?') == '5'
assert SIM.captcha_answer('Quanto é 2 − 2?') == '0'
assert SIM.captcha_answer('pergunta inválida') is None
assert 'method=\'GET\'' in (ROOT / 'tools' / 'simular_todos.py').read_text()
print('✓ bot simulator solves add/subtract CAPTCHAs, including zero, before registration')
