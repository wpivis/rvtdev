import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { InterviewerAvatar } from '../InterviewerAvatar';

describe('InterviewerAvatar', () => {
  test('labels the face with its state', () => {
    const { container } = render(<InterviewerAvatar state="thinking" size={120} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Interviewer, thinking');
    expect(svg?.getAttribute('width')).toBe('120');
  });

  test('hides a decorative face from screen readers', () => {
    const { container } = render(<InterviewerAvatar state="idle" decorative />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('role')).toBeNull();
  });

  test('animates the loop only while listening or thinking', () => {
    const listening = render(<InterviewerAvatar state="listening" />).container;
    expect(listening.querySelector('.rv-avatar-spin')).not.toBeNull();
    expect(listening.querySelector('.rv-avatar-blink')).not.toBeNull();

    const thinking = render(<InterviewerAvatar state="thinking" />).container;
    expect(thinking.querySelector('.rv-avatar-drift')).not.toBeNull();

    const idle = render(<InterviewerAvatar state="idle" />).container;
    expect(idle.querySelector('.rv-avatar-spin, .rv-avatar-drift, .rv-avatar-talk')).toBeNull();
  });

  test('opens the mouth only while speaking', () => {
    const speaking = render(<InterviewerAvatar state="speaking" />).container;
    expect(speaking.querySelector('.rv-avatar-talk ellipse')).not.toBeNull();
    const idle = render(<InterviewerAvatar state="idle" />).container;
    expect(idle.querySelector('.rv-avatar-talk')).toBeNull();
  });

  test('shows thought dots only at large sizes', () => {
    expect(render(<InterviewerAvatar state="thinking" size={160} />).container.querySelector('.rv-avatar-dots')).not.toBeNull();
    expect(render(<InterviewerAvatar state="thinking" size={32} />).container.querySelector('.rv-avatar-dots')).toBeNull();
  });
});
