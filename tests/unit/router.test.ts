import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    HashRouter,
    consumePendingQuizSubView,
    isGrammarHash,
    router as appRouter
} from '@/router';

describe('HashRouter (< 40 lines router)', () => {
    let router: HashRouter;

    beforeEach(() => {
        window.location.hash = '';
        router = new HashRouter(['home', 'contribute', 'quiz', 'game'], 'home');
    });

    it('falls back to default route if hash is empty', () => {
        const callback = vi.fn();
        router.init(callback);

        expect(callback).toHaveBeenCalledWith('home');
    });

    it('navigates to valid route and updates location hash', () => {
        const callback = vi.fn();
        router.init(callback);

        router.navigate('quiz');
        expect(window.location.hash).toBe('#quiz');
        expect(callback).toHaveBeenCalledWith('quiz');
    });

    it('falls back to default route when navigating to an unknown route', () => {
        const callback = vi.fn();
        router.init(callback);

        window.location.hash = '#invalid-route';
        window.dispatchEvent(new HashChangeEvent('hashchange'));

        expect(callback).toHaveBeenCalledWith('home');
    });

    it('correctly handles routes with leading slash', () => {
        const callback = vi.fn();
        router.init(callback);

        window.location.hash = '#/contribute';
        window.dispatchEvent(new HashChangeEvent('hashchange'));

        expect(callback).toHaveBeenCalledWith('contribute');
    });

    it('normalizes uppercase hash routes and query strings (UX-18)', () => {
        const callback = vi.fn();
        router.init(callback);

        window.location.hash = '#Quiz';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        expect(callback).toHaveBeenLastCalledWith('quiz');

        window.location.hash = '#/HOME?q=rung&dir=viet_to_ethnic';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        expect(callback).toHaveBeenLastCalledWith('home');

        router.navigate('GAME?level=2');
        expect(window.location.hash).toBe('#game');
        expect(callback).toHaveBeenLastCalledWith('game');
    });

    it('calls handler again if navigating to current route', () => {
        const callback = vi.fn();
        router.init(callback);

        router.navigate('game');
        expect(callback).toHaveBeenLastCalledWith('game');

        router.navigate('game');
        expect(callback).toHaveBeenCalledTimes(3);
    });

    it('resolves #profile and #account alias on the app router instance', () => {
        const cb = vi.fn();
        window.location.hash = '#account';
        appRouter.init(cb);
        expect(cb).toHaveBeenLastCalledWith('profile');

        appRouter.navigate('profile');
        expect(window.location.hash).toBe('#profile');
        expect(cb).toHaveBeenLastCalledWith('profile');
    });

    it('resolves #grammar and #ngu-phap aliases to quiz and signals grammar subview', () => {
        const cb = vi.fn();
        expect(isGrammarHash('#grammar')).toBe(true);
        expect(isGrammarHash('#/ngu-phap?tab=v4')).toBe(true);
        expect(isGrammarHash('#quiz')).toBe(false);

        window.location.hash = '#grammar';
        appRouter.init(cb);
        expect(cb).toHaveBeenLastCalledWith('quiz');
        expect(consumePendingQuizSubView()).toBe('grammar');
        expect(consumePendingQuizSubView()).toBeNull();

        window.location.hash = '#ngu-phap';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        expect(cb).toHaveBeenLastCalledWith('quiz');
        expect(consumePendingQuizSubView()).toBe('grammar');

        appRouter.navigate('grammar');
        expect(window.location.hash).toBe('#quiz');
        expect(cb).toHaveBeenLastCalledWith('quiz');
        expect(consumePendingQuizSubView()).toBe('grammar');
    });
});
