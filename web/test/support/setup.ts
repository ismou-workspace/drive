import { configure } from '@testing-library/react';

// Rendering the whole app in jsdom takes about a second under load: the default 1 s of
// `findBy*` and `waitFor` made tests fail by chance, whatever their order.
configure({ asyncUtilTimeout: 5000 });
