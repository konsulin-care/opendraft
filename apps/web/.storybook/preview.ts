import '../src/index.css';
import type { Preview } from '@storybook/react-vite';

/**
 * Global Storybook preview: loads Tailwind styles and enables autodocs.
 */
const preview: Preview = {
  tags: ['autodocs'],
  parameters: { layout: 'centered' },
};

export default preview;
